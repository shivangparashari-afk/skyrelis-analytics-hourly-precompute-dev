/**
 * ============================================================
 * AWS LAMBDA HANDLER
 * ============================================================
 * 
 * Entry point for Lambda execution.
 * 
 * ERROR HANDLING:
 * - Returns detailed error information
 * - Tracks failed hours for recovery
 * - Provides retry recommendations
 * - Never throws (always returns structured response)
 * 
 * INVOCATION OPTIONS:
 * 
 * 1. Scheduled (no payload) - processes previous hour
 *    {}
 * 
 * 2. Specific hour
 *    { "hourBucket": "2026-02-15T14:00:00Z" }
 * 
 * 3. Backfill last N days/hours
 *    { "backfill": "7d" }
 *    { "backfill": "24h" }
 * 
 * 4. Backfill date range
 *    { "backfillStart": "2026-02-01T00:00:00Z", "backfillEnd": "2026-02-10T00:00:00Z" }
 * 
 * 5. Retry failed hours
 *    { "retryFailed": true }
 */

import { Context } from 'aws-lambda';
import { runRollupForHour, runBackfill, retryFailedHours, RollupResult, BackfillResult } from '../rollup/executor';
import { logger } from '../utils/logger';
import { createErrorReport } from '../utils/errors';
import { createRecoverySummary, resetFailureTracker, FailedHour } from '../rollup/recovery';

// ------------------------------------------------------------
// TYPES
// ------------------------------------------------------------

interface LambdaEvent {
  hourBucket?: string;
  backfill?: string;
  backfillStart?: string;
  backfillEnd?: string;
  retryFailed?: boolean;
  maxRetryAttempts?: number;
}

interface LambdaResponse {
  statusCode: number;
  body: {
    success: boolean;
    message: string;
    result?: RollupResult | RollupResult[] | BackfillResult;
    recovery?: {
      hasFailures: boolean;
      failedHours: FailedHour[];
      recoveryNeeded: boolean;
      retryableCount: number;
    };
    error?: {
      code: string;
      message: string;
      retryable: boolean;
    };
    metadata: {
      requestId: string;
      functionName: string;
      executionTimeMs: number;
      timestamp: string;
    };
  };
}

// ------------------------------------------------------------
// HANDLER
// ------------------------------------------------------------

export async function handler(
  event: LambdaEvent,
  context: Context
): Promise<LambdaResponse> {
  const startTime = Date.now();

  logger.info('========================================');
  logger.info(`Lambda invoked: ${context.functionName}`);
  logger.info(`Request ID: ${context.awsRequestId}`);
  logger.info(`Event: ${JSON.stringify(event)}`);
  logger.info('========================================');

  // Reset failure tracker for fresh invocation (except for retry)
  if (!event.retryFailed) {
    resetFailureTracker();
  }

  try {
    // ----------------------------------------
    // OPTION 1: Retry failed hours
    // ----------------------------------------
    if (event.retryFailed) {
      logger.info('Retrying failed hours...');

      const results = await retryFailedHours(event.maxRetryAttempts || 3);
      const successCount = results.filter(r => r.success).length;

      return createResponse(
        successCount === results.length ? 200 : 207,
        successCount === results.length,
        `Retry complete: ${successCount}/${results.length} hours recovered`,
        results,
        context,
        startTime
      );
    }

    // ----------------------------------------
    // OPTION 2: Quick backfill (e.g., "7d")
    // ----------------------------------------
    if (event.backfill) {
      logger.info(`Running backfill: ${event.backfill}`);

      const result = await runBackfill(event.backfill);

      return createResponse(
        result.recovery.hasFailures ? 207 : 200,
        !result.recovery.hasFailures,
        `Backfill complete: ${result.summary.successfulHours}/${result.summary.totalHours} hours, ${result.summary.totalDocuments} documents`,
        result,
        context,
        startTime
      );
    }

    // ----------------------------------------
    // OPTION 3: Date range backfill
    // ----------------------------------------
    if (event.backfillStart && event.backfillEnd) {
      logger.info(`Running backfill: ${event.backfillStart} to ${event.backfillEnd}`);

      const result = await runBackfill({
        start: event.backfillStart,
        end: event.backfillEnd,
      });

      return createResponse(
        result.recovery.hasFailures ? 207 : 200,
        !result.recovery.hasFailures,
        `Backfill complete: ${result.summary.successfulHours}/${result.summary.totalHours} hours, ${result.summary.totalDocuments} documents`,
        result,
        context,
        startTime
      );
    }

    // ----------------------------------------
    // OPTION 4: Single hour (or previous hour)
    // ----------------------------------------
    const result = await runRollupForHour(event.hourBucket);

    return createResponse(
      result.success ? 200 : 500,
      result.success,
      result.success
        ? `Rollup complete: ${result.documentsCreated} documents`
        : `Rollup failed: ${result.error}`,
      result,
      context,
      startTime
    );

  } catch (error) {
    // This should rarely happen since runRollupForHour catches errors
    const report = createErrorReport(error);

    logger.error('========================================');
    logger.error('UNHANDLED ERROR');
    logger.error(`Code: ${report.errorCode}`);
    logger.error(`Message: ${report.message}`);
    logger.error(`Retryable: ${report.retryable}`);
    logger.error('========================================');

    return {
      statusCode: 500,
      body: {
        success: false,
        message: `Unhandled error: ${report.message}`,
        error: {
          code: report.errorCode,
          message: report.message,
          retryable: report.retryable,
        },
        recovery: createRecoverySummary(),
        metadata: {
          requestId: context.awsRequestId,
          functionName: context.functionName,
          executionTimeMs: Date.now() - startTime,
          timestamp: new Date().toISOString(),
        },
      },
    };
  }
}

// ------------------------------------------------------------
// HELPERS
// ------------------------------------------------------------

function createResponse(
  statusCode: number,
  success: boolean,
  message: string,
  result: RollupResult | RollupResult[] | BackfillResult,
  context: Context,
  startTime: number
): LambdaResponse {
  const recovery = createRecoverySummary();

  // Add recovery info to message if there are failures
  let finalMessage = message;
  if (recovery.hasFailures) {
    finalMessage += ` (${recovery.retryableCount} hours can be retried)`;
  }

  logger.info('========================================');
  logger.info('LAMBDA COMPLETE');
  logger.info(`Status: ${statusCode}`);
  logger.info(`Message: ${finalMessage}`);
  logger.info(`Has failures: ${recovery.hasFailures}`);
  logger.info('========================================');

  return {
    statusCode,
    body: {
      success,
      message: finalMessage,
      result,
      recovery,
      metadata: {
        requestId: context.awsRequestId,
        functionName: context.functionName,
        executionTimeMs: Date.now() - startTime,
        timestamp: new Date().toISOString(),
      },
    },
  };
}

// CommonJS export for Lambda
module.exports = { handler };
