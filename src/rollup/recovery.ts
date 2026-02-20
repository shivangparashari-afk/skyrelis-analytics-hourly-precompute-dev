/**
 * ============================================================
 * FAILURE RECOVERY
 * ============================================================
 * 
 * Handles failures and provides recovery mechanisms.
 * Tracks failed hours for retry and ensures data completeness.
 */

import { logger } from '../utils/logger';
import { RollupResult } from './executor';

// ------------------------------------------------------------
// TYPES
// ------------------------------------------------------------

export interface FailedHour {
  hourBucket: string;
  error: string;
  errorCode: string;
  attempts: number;
  lastAttempt: string;
  retryable: boolean;
}

export interface RecoveryState {
  failedHours: FailedHour[];
  lastSuccessfulHour: string | null;
  totalFailures: number;
  totalRecovered: number;
}

// ------------------------------------------------------------
// FAILURE TRACKER
// ------------------------------------------------------------

/**
 * Tracks failed hours for recovery
 */
export class FailureTracker {
  private failures: Map<string, FailedHour> = new Map();
  private recovered: Set<string> = new Set();
  private lastSuccess: string | null = null;

  /**
   * Record a failed hour
   */
  recordFailure(
    hourBucket: string,
    error: string,
    errorCode: string = 'UNKNOWN',
    retryable: boolean = true
  ): void {
    const existing = this.failures.get(hourBucket);

    this.failures.set(hourBucket, {
      hourBucket,
      error,
      errorCode,
      attempts: (existing?.attempts || 0) + 1,
      lastAttempt: new Date().toISOString(),
      retryable,
    });

    logger.error(`Recorded failure for ${hourBucket}: ${error} (attempt ${this.failures.get(hourBucket)!.attempts})`);
  }

  /**
   * Record a successful hour
   */
  recordSuccess(hourBucket: string): void {
    // If this was previously failed, mark as recovered
    if (this.failures.has(hourBucket)) {
      this.recovered.add(hourBucket);
      this.failures.delete(hourBucket);
      logger.info(`Recovered previously failed hour: ${hourBucket}`);
    }

    this.lastSuccess = hourBucket;
  }

  /**
   * Get all failed hours that can be retried
   */
  getRetryableFailures(maxAttempts: number = 3): FailedHour[] {
    return Array.from(this.failures.values())
      .filter(f => f.retryable && f.attempts < maxAttempts)
      .sort((a, b) => a.hourBucket.localeCompare(b.hourBucket));
  }

  /**
   * Get all failed hours (including non-retryable)
   */
  getAllFailures(): FailedHour[] {
    return Array.from(this.failures.values())
      .sort((a, b) => a.hourBucket.localeCompare(b.hourBucket));
  }

  /**
   * Get recovery state summary
   */
  getState(): RecoveryState {
    return {
      failedHours: this.getAllFailures(),
      lastSuccessfulHour: this.lastSuccess,
      totalFailures: this.failures.size,
      totalRecovered: this.recovered.size,
    };
  }

  /**
   * Check if there are any failures
   */
  hasFailures(): boolean {
    return this.failures.size > 0;
  }

  /**
   * Clear all failures (use after successful recovery)
   */
  clear(): void {
    this.failures.clear();
    this.recovered.clear();
  }
}

// ------------------------------------------------------------
// GLOBAL TRACKER INSTANCE
// ------------------------------------------------------------

let globalTracker: FailureTracker | null = null;

export function getFailureTracker(): FailureTracker {
  if (!globalTracker) {
    globalTracker = new FailureTracker();
  }
  return globalTracker;
}

export function resetFailureTracker(): void {
  globalTracker = new FailureTracker();
}

// ------------------------------------------------------------
// RECOVERY HELPERS
// ------------------------------------------------------------

/**
 * Process rollup results and track failures
 */
export function processResults(results: RollupResult[]): {
  successful: number;
  failed: number;
  failedHours: string[];
} {
  const tracker = getFailureTracker();
  let successful = 0;
  let failed = 0;
  const failedHours: string[] = [];

  for (const result of results) {
    if (result.success) {
      tracker.recordSuccess(result.hourBucket);
      successful++;
    } else {
      tracker.recordFailure(
        result.hourBucket,
        result.error || 'Unknown error',
        'ROLLUP_FAILED',
        true
      );
      failed++;
      failedHours.push(result.hourBucket);
    }
  }

  return { successful, failed, failedHours };
}

/**
 * Log recovery state summary
 */
export function logRecoveryState(): void {
  const state = getFailureTracker().getState();

  if (state.totalFailures === 0 && state.totalRecovered === 0) {
    return;  // Nothing to report
  }

  logger.info('');
  logger.info('╔════════════════════════════════════════════════════════════╗');
  logger.info('║                   RECOVERY STATUS                          ║');
  logger.info('╠════════════════════════════════════════════════════════════╣');
  logger.info(`║  Failed hours:     ${String(state.totalFailures).padEnd(37)}║`);
  logger.info(`║  Recovered hours:  ${String(state.totalRecovered).padEnd(37)}║`);
  logger.info(`║  Last successful:  ${(state.lastSuccessfulHour || 'none').padEnd(37)}║`);
  logger.info('╚════════════════════════════════════════════════════════════╝');

  if (state.failedHours.length > 0) {
    logger.info('');
    logger.info('Failed hours:');
    for (const failure of state.failedHours) {
      logger.info(`  - ${failure.hourBucket}: ${failure.error} (attempts: ${failure.attempts})`);
    }
  }

  logger.info('');
}

/**
 * Create a summary for Lambda response
 */
export function createRecoverySummary(): {
  hasFailures: boolean;
  failedHours: FailedHour[];
  recoveryNeeded: boolean;
  retryableCount: number;
} {
  const tracker = getFailureTracker();
  const failures = tracker.getAllFailures();
  const retryable = tracker.getRetryableFailures();

  return {
    hasFailures: failures.length > 0,
    failedHours: failures,
    recoveryNeeded: retryable.length > 0,
    retryableCount: retryable.length,
  };
}
