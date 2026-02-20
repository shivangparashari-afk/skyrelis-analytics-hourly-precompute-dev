/**
 * ============================================================
 * ROLLUP EXECUTOR
 * ============================================================
 * 
 * Main entry point for running hourly rollups.
 * 
 * ERROR HANDLING:
 * - Retries on transient failures (connection, timeout)
 * - Tracks failed hours for recovery
 * - Validates data before indexing
 * - Circuit breaker for catastrophic failures
 * - Comprehensive logging for debugging
 * 
 * This is the SOURCE OF TRUTH - reliability is critical.
 */

import { INDICES, PROCESSING, HIGH_VOLUME } from '../config/settings';
import { logger } from '../utils/logger';
import { TimeRange, getHourBucket, getTimeRange, parseRelativeTime } from '../utils/time';
import {
  ConnectionError,
  classifyError,
  withRetry,
  createErrorReport,
} from '../utils/errors';
import { runAggregation, bulkIndex, ensureIndexExists, refreshIndex, BulkResult, healthCheck } from '../opensearch/client';
import { buildQuery, AfterKey } from './query-builder';
import { transformResponse, RollupDocument } from './transform';
import { validateBatch, validateHourBucket, validateBackfillRange } from './validation';
import {
  getFailureTracker,
  resetFailureTracker,
  processResults,
  logRecoveryState,
  createRecoverySummary,
  FailedHour,
} from './recovery';

// ------------------------------------------------------------
// TYPES
// ------------------------------------------------------------

export interface RollupResult {
  hourBucket: string;
  success: boolean;
  documentsCreated: number;
  documentsFailed: number;
  documentsSkipped: number;
  totalGroups: number;
  pagesProcessed: number;
  executionTimeMs: number;
  error?: string;
  errorCode?: string;
  retryable?: boolean;
}

export interface BackfillResult {
  results: RollupResult[];
  summary: {
    totalHours: number;
    successfulHours: number;
    failedHours: number;
    totalDocuments: number;
    totalFailed: number;
    executionTimeMs: number;
  };
  recovery: {
    hasFailures: boolean;
    failedHours: FailedHour[];
    recoveryNeeded: boolean;
    retryableCount: number;
  };
}

interface ProcessingStats {
  totalGroups: number;
  indexed: number;
  failed: number;
  skipped: number;
  pages: number;
  startTime: number;
}

// ------------------------------------------------------------
// MAIN FUNCTIONS
// ------------------------------------------------------------

/**
 * Run rollup for a single hour
 * 
 * @param hourBucket - Which hour to process (e.g., "2026-02-15T14:00:00Z")
 *                     If not provided, processes the previous hour
 */
export async function runRollupForHour(hourBucket?: string): Promise<RollupResult> {
  const startTime = Date.now();
  const hour = hourBucket || getHourBucket();

  // Validate input
  try {
    validateHourBucket(hour);
  } catch (error) {
    const report = createErrorReport(error);
    return {
      hourBucket: hour,
      success: false,
      documentsCreated: 0,
      documentsFailed: 0,
      documentsSkipped: 0,
      totalGroups: 0,
      pagesProcessed: 0,
      executionTimeMs: Date.now() - startTime,
      error: report.message,
      errorCode: report.errorCode,
      retryable: false,
    };
  }

  const timeRange = getTimeRange(hour);

  logHeader(hour, timeRange);

  try {
    // Step 1: Health check
    await performHealthCheck();

    // Step 2: Ensure target index exists
    await withRetry(
      () => ensureIndexExists(INDICES.hourlyRollup),
      { maxRetries: 3, baseDelayMs: 2000 },
      { operation: 'ensureIndexExists', index: INDICES.hourlyRollup }
    );

    // Step 3: Process data with streaming and retry
    const stats = await processWithStreaming(timeRange, hour);

    // Step 4: Refresh index
    await safeRefreshIndex();

    const executionTimeMs = Date.now() - startTime;

    logComplete(stats, executionTimeMs);

    // Record success
    getFailureTracker().recordSuccess(hour);

    return {
      hourBucket: hour,
      success: stats.failed === 0,
      documentsCreated: stats.indexed,
      documentsFailed: stats.failed,
      documentsSkipped: stats.skipped,
      totalGroups: stats.totalGroups,
      pagesProcessed: stats.pages,
      executionTimeMs,
    };

  } catch (error) {
    const report = createErrorReport(error);
    const executionTimeMs = Date.now() - startTime;

    logger.error(`Rollup failed for ${hour}: ${report.message}`);
    logger.error(`Error code: ${report.errorCode}, Retryable: ${report.retryable}`);

    // Record failure for recovery
    getFailureTracker().recordFailure(
      hour,
      report.message,
      report.errorCode,
      report.retryable
    );

    return {
      hourBucket: hour,
      success: false,
      documentsCreated: 0,
      documentsFailed: 0,
      documentsSkipped: 0,
      totalGroups: 0,
      pagesProcessed: 0,
      executionTimeMs,
      error: report.message,
      errorCode: report.errorCode,
      retryable: report.retryable,
    };
  }
}

/**
 * Run rollup for multiple hours (backfill)
 * 
 * @param input - Either "7d", "24h" or { start, end } dates
 */
export async function runBackfill(
  input: string | { start: string; end: string }
): Promise<BackfillResult> {
  const backfillStart = Date.now();

  // Reset failure tracker for fresh backfill
  resetFailureTracker();

  // Parse input
  let timeRange: TimeRange;
  if (typeof input === 'string') {
    timeRange = parseRelativeTime(input);
  } else {
    timeRange = {
      start: new Date(input.start),
      end: new Date(input.end),
    };
  }

  // Validate range
  validateBackfillRange(timeRange.start, timeRange.end);

  // Calculate hours
  const totalHours = Math.floor(
    (timeRange.end.getTime() - timeRange.start.getTime()) / (1000 * 60 * 60)
  );

  logBackfillStart(timeRange, totalHours);

  const results: RollupResult[] = [];
  let current = new Date(timeRange.start);
  let processed = 0;
  let consecutiveFailures = 0;
  const MAX_CONSECUTIVE_FAILURES = 5;

  while (current < timeRange.end) {
    processed++;
    const hourBucket = getHourBucket(current);

    logger.info(`[${processed}/${totalHours}] Processing ${hourBucket}`);

    const result = await runRollupForHour(hourBucket);
    results.push(result);

    // Track consecutive failures
    if (result.success) {
      consecutiveFailures = 0;
    } else {
      consecutiveFailures++;

      // Stop if too many consecutive failures (likely systemic issue)
      if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        logger.error(`Stopping backfill: ${MAX_CONSECUTIVE_FAILURES} consecutive failures`);
        logger.error('This indicates a systemic issue. Please investigate.');
        break;
      }

      // If not retryable, log but continue
      if (!result.retryable) {
        logger.warn(`Non-retryable failure for ${hourBucket}, continuing with next hour`);
      }
    }

    // Check circuit breaker (only with sufficient data)
    const circuitCheck = checkBackfillCircuitBreaker(results);
    if (circuitCheck.triggered) {
      logger.error(`Circuit breaker: ${circuitCheck.reason}`);
      break;
    }

    // Move to next hour
    current = new Date(current.getTime() + 60 * 60 * 1000);
  }

  // Process results and track failures
  const { successful, failed } = processResults(results);

  // Log recovery state
  logRecoveryState();

  // Calculate summary
  const totalDocs = results.reduce((sum, r) => sum + r.documentsCreated, 0);
  const totalFailed = results.reduce((sum, r) => sum + r.documentsFailed, 0);

  logBackfillComplete(processed, successful, failed, totalDocs, totalFailed, Date.now() - backfillStart);

  return {
    results,
    summary: {
      totalHours: processed,
      successfulHours: successful,
      failedHours: failed,
      totalDocuments: totalDocs,
      totalFailed,
      executionTimeMs: Date.now() - backfillStart,
    },
    recovery: createRecoverySummary(),
  };
}

/**
 * Retry failed hours from previous run
 */
export async function retryFailedHours(maxAttempts: number = 3): Promise<RollupResult[]> {
  const tracker = getFailureTracker();
  const retryable = tracker.getRetryableFailures(maxAttempts);

  if (retryable.length === 0) {
    logger.info('No failed hours to retry');
    return [];
  }

  logger.info(`Retrying ${retryable.length} failed hours...`);

  const results: RollupResult[] = [];

  for (const failure of retryable) {
    logger.info(`Retrying ${failure.hourBucket} (attempt ${failure.attempts + 1})`);
    const result = await runRollupForHour(failure.hourBucket);
    results.push(result);

    if (result.success) {
      logger.info(`Successfully recovered ${failure.hourBucket}`);
    }
  }

  logRecoveryState();

  return results;
}

// ------------------------------------------------------------
// STREAMING PROCESSOR (handles high volume)
// ------------------------------------------------------------

async function processWithStreaming(
  timeRange: TimeRange,
  hourBucket: string
): Promise<ProcessingStats> {

  const stats: ProcessingStats = {
    totalGroups: 0,
    indexed: 0,
    failed: 0,
    skipped: 0,
    pages: 0,
    startTime: Date.now(),
  };

  let afterKey: AfterKey | undefined;
  let pendingDocs: RollupDocument[] = [];

  while (true) {
    stats.pages++;

    // Fetch one page with retry
    const response = await withRetry(
      async () => {
        logger.debug(`Fetching page ${stats.pages}...`);
        const query = buildQuery(timeRange, afterKey);
        return runAggregation(INDICES.sourceLogs, query);
      },
      {
        maxRetries: 3,
        baseDelayMs: 2000,
        onRetry: (attempt, error) => {
          logger.warn(`Page ${stats.pages} fetch failed (attempt ${attempt}): ${error.message}`);
        },
      },
      { operation: 'fetchPage', page: stats.pages, hourBucket }
    );

    // Transform results
    let documents: RollupDocument[];
    let nextKey: AfterKey | undefined;

    try {
      const transformed = transformResponse(response, hourBucket);
      documents = transformed.documents;
      nextKey = transformed.afterKey;
    } catch (error) {
      logger.error(`Transform failed for page ${stats.pages}: ${error}`);
      throw classifyError(error, { operation: 'transform', page: stats.pages });
    }

    if (documents.length === 0) {
      break;
    }

    stats.totalGroups += documents.length;

    // Validate documents
    const { valid, invalid } = validateBatch(documents, hourBucket);
    stats.skipped += invalid.length;
    pendingDocs.push(...valid);

    // Log progress
    if (stats.totalGroups % HIGH_VOLUME.progressInterval === 0 || stats.pages === 1) {
      const elapsed = ((Date.now() - stats.startTime) / 1000).toFixed(1);
      logger.info(`  Progress: ${stats.totalGroups} groups, ${stats.pages} pages, ${elapsed}s`);
    }

    // Index when we have enough documents
    if (pendingDocs.length >= PROCESSING.bulkBatchSize) {
      const result = await indexBatchWithRetry(pendingDocs, hourBucket);
      stats.indexed += result.success;
      stats.failed += result.failed;
      pendingDocs = [];

      // Check circuit breaker
      if (checkStreamingCircuitBreaker(stats)) {
        throw classifyError(
          new Error('Circuit breaker triggered: error rate too high'),
          { stats }
        );
      }
    }

    // Check if more pages
    if (!nextKey) {
      break;
    }

    afterKey = nextKey;

    // Safety limits
    if (stats.pages >= PROCESSING.maxPages) {
      logger.warn(`Hit pagination limit (${PROCESSING.maxPages} pages)`);
      break;
    }

    // Memory warning
    if (pendingDocs.length > HIGH_VOLUME.memoryWarningThreshold) {
      logger.warn(`High memory usage: ${pendingDocs.length} docs pending`);
    }

    // Small delay to prevent overwhelming OpenSearch
    if (PROCESSING.pageFetchDelayMs > 0) {
      await sleep(PROCESSING.pageFetchDelayMs);
    }
  }

  // Index remaining documents
  if (pendingDocs.length > 0) {
    const result = await indexBatchWithRetry(pendingDocs, hourBucket);
    stats.indexed += result.success;
    stats.failed += result.failed;
  }

  return stats;
}

// ------------------------------------------------------------
// HELPER FUNCTIONS
// ------------------------------------------------------------

/**
 * Perform health check before processing
 */
async function performHealthCheck(): Promise<void> {
  const healthy = await withRetry(
    () => healthCheck(),
    { maxRetries: 3, baseDelayMs: 2000 },
    { operation: 'healthCheck' }
  );

  if (!healthy) {
    throw new ConnectionError('OpenSearch cluster is not healthy');
  }
}

/**
 * Index a batch with retry logic
 */
async function indexBatchWithRetry(
  documents: RollupDocument[],
  hourBucket: string
): Promise<BulkResult> {
  return withRetry(
    () => bulkIndex(
      INDICES.hourlyRollup,
      documents.map(doc => ({
        id: doc.doc_id,
        data: doc as unknown as Record<string, unknown>,
      }))
    ),
    {
      maxRetries: 3,
      baseDelayMs: 2000,
      onRetry: (attempt, error) => {
        logger.warn(`Bulk index failed (attempt ${attempt}): ${error.message}`);
      },
    },
    { operation: 'bulkIndex', hourBucket, documentCount: documents.length }
  );
}

/**
 * Safely refresh index (don't fail if refresh fails)
 */
async function safeRefreshIndex(): Promise<void> {
  try {
    await refreshIndex(INDICES.hourlyRollup);
  } catch (error) {
    logger.warn(`Index refresh failed (non-critical): ${error}`);
  }
}

/**
 * Check circuit breaker for streaming
 */
function checkStreamingCircuitBreaker(stats: ProcessingStats): boolean {
  const total = stats.indexed + stats.failed;
  if (total < 100) return false;

  const errorRate = (stats.failed / total) * 100;
  if (errorRate > HIGH_VOLUME.maxErrorRate) {
    logger.error(`Error rate ${errorRate.toFixed(1)}% exceeds threshold ${HIGH_VOLUME.maxErrorRate}%`);
    return true;
  }

  return false;
}

/**
 * Check circuit breaker for backfill
 */
function checkBackfillCircuitBreaker(results: RollupResult[]): {
  triggered: boolean;
  reason?: string;
} {
  // Count documents (not hours with no data)
  const totalDocs = results.reduce((sum, r) => sum + r.documentsCreated, 0);
  const totalFailed = results.reduce((sum, r) => sum + r.documentsFailed, 0);
  const totalAttempted = totalDocs + totalFailed;

  // Only check if we have enough samples
  if (totalAttempted < 10) {
    return { triggered: false };
  }

  const errorRate = (totalFailed / totalAttempted) * 100;
  if (errorRate > HIGH_VOLUME.maxErrorRate) {
    return {
      triggered: true,
      reason: `Error rate ${errorRate.toFixed(1)}% exceeds ${HIGH_VOLUME.maxErrorRate}%`,
    };
  }

  return { triggered: false };
}

// ------------------------------------------------------------
// LOGGING HELPERS
// ------------------------------------------------------------

function logHeader(hour: string, timeRange: TimeRange): void {
  logger.info('');
  logger.info('╔════════════════════════════════════════════════════════════╗');
  logger.info('║                    HOURLY ROLLUP                           ║');
  logger.info('╠════════════════════════════════════════════════════════════╣');
  logger.info(`║  Hour:   ${hour}                        ║`);
  logger.info(`║  From:   ${timeRange.start.toISOString()}                  ║`);
  logger.info(`║  To:     ${timeRange.end.toISOString()}                  ║`);
  logger.info(`║  Source: ${INDICES.sourceLogs.padEnd(43)}║`);
  logger.info(`║  Target: ${INDICES.hourlyRollup.padEnd(43)}║`);
  logger.info('╚════════════════════════════════════════════════════════════╝');
  logger.info('');
}

function logComplete(stats: ProcessingStats, executionTimeMs: number): void {
  const rate = stats.totalGroups > 0
    ? Math.round(stats.totalGroups / (executionTimeMs / 1000))
    : 0;

  logger.info('');
  logger.info('╔════════════════════════════════════════════════════════════╗');
  logger.info('║                      COMPLETE                              ║');
  logger.info('╠════════════════════════════════════════════════════════════╣');
  logger.info(`║  Total groups:      ${String(stats.totalGroups).padEnd(36)}║`);
  logger.info(`║  Documents indexed: ${String(stats.indexed).padEnd(36)}║`);
  logger.info(`║  Documents failed:  ${String(stats.failed).padEnd(36)}║`);
  logger.info(`║  Documents skipped: ${String(stats.skipped).padEnd(36)}║`);
  logger.info(`║  Pages processed:   ${String(stats.pages).padEnd(36)}║`);
  logger.info(`║  Time:              ${String(executionTimeMs + 'ms').padEnd(36)}║`);
  logger.info(`║  Rate:              ${String(rate + ' groups/sec').padEnd(36)}║`);
  logger.info('╚════════════════════════════════════════════════════════════╝');
  logger.info('');
}

function logBackfillStart(timeRange: TimeRange, totalHours: number): void {
  logger.info('');
  logger.info('╔════════════════════════════════════════════════════════════╗');
  logger.info('║                      BACKFILL                              ║');
  logger.info('╠════════════════════════════════════════════════════════════╣');
  logger.info(`║  From:  ${timeRange.start.toISOString()}                   ║`);
  logger.info(`║  To:    ${timeRange.end.toISOString()}                   ║`);
  logger.info(`║  Hours: ${String(totalHours).padEnd(48)}║`);
  logger.info('╚════════════════════════════════════════════════════════════╝');
  logger.info('');
}

function logBackfillComplete(
  processed: number,
  successful: number,
  failed: number,
  totalDocs: number,
  totalFailed: number,
  executionTimeMs: number
): void {
  logger.info('');
  logger.info('╔════════════════════════════════════════════════════════════╗');
  logger.info('║                  BACKFILL COMPLETE                         ║');
  logger.info('╠════════════════════════════════════════════════════════════╣');
  logger.info(`║  Hours processed:   ${String(processed).padEnd(36)}║`);
  logger.info(`║  Hours successful:  ${String(successful).padEnd(36)}║`);
  logger.info(`║  Hours failed:      ${String(failed).padEnd(36)}║`);
  logger.info(`║  Total documents:   ${String(totalDocs).padEnd(36)}║`);
  logger.info(`║  Documents failed:  ${String(totalFailed).padEnd(36)}║`);
  logger.info(`║  Total time:        ${String(Math.round(executionTimeMs / 1000) + 's').padEnd(36)}║`);
  logger.info('╚════════════════════════════════════════════════════════════╝');
  logger.info('');
}

// ------------------------------------------------------------
// UTILITIES
// ------------------------------------------------------------

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
