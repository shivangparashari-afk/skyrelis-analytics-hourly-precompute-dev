/**
 * ============================================================
 * ERROR HANDLING
 * ============================================================
 * 
 * Custom error types and error handling utilities.
 * These help identify what went wrong and how to recover.
 */

// ------------------------------------------------------------
// ERROR TYPES
// ------------------------------------------------------------

/**
 * Base error for all rollup errors
 */
export class RollupError extends Error {
  public readonly code: string;
  public readonly retryable: boolean;
  public readonly context: Record<string, unknown>;

  constructor(
    message: string,
    code: string,
    retryable: boolean = false,
    context: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = 'RollupError';
    this.code = code;
    this.retryable = retryable;
    this.context = context;
  }
}

/**
 * OpenSearch connection errors
 */
export class ConnectionError extends RollupError {
  constructor(message: string, context: Record<string, unknown> = {}) {
    super(message, 'CONNECTION_ERROR', true, context);
    this.name = 'ConnectionError';
  }
}

/**
 * OpenSearch query errors
 */
export class QueryError extends RollupError {
  constructor(message: string, context: Record<string, unknown> = {}) {
    super(message, 'QUERY_ERROR', true, context);
    this.name = 'QueryError';
  }
}

/**
 * Index/write errors
 */
export class IndexError extends RollupError {
  constructor(message: string, context: Record<string, unknown> = {}) {
    super(message, 'INDEX_ERROR', true, context);
    this.name = 'IndexError';
  }
}

/**
 * Data transformation errors
 */
export class TransformError extends RollupError {
  constructor(message: string, context: Record<string, unknown> = {}) {
    super(message, 'TRANSFORM_ERROR', false, context);
    this.name = 'TransformError';
  }
}

/**
 * Validation errors
 */
export class ValidationError extends RollupError {
  constructor(message: string, context: Record<string, unknown> = {}) {
    super(message, 'VALIDATION_ERROR', false, context);
    this.name = 'ValidationError';
  }
}

/**
 * Timeout errors
 */
export class TimeoutError extends RollupError {
  constructor(message: string, context: Record<string, unknown> = {}) {
    super(message, 'TIMEOUT_ERROR', true, context);
    this.name = 'TimeoutError';
  }
}

/**
 * Circuit breaker triggered
 */
export class CircuitBreakerError extends RollupError {
  constructor(message: string, context: Record<string, unknown> = {}) {
    super(message, 'CIRCUIT_BREAKER', false, context);
    this.name = 'CircuitBreakerError';
  }
}

// ------------------------------------------------------------
// ERROR CLASSIFICATION
// ------------------------------------------------------------

/**
 * Classify an error and wrap it in appropriate type
 */
export function classifyError(error: unknown, context: Record<string, unknown> = {}): RollupError {
  const message = error instanceof Error ? error.message : String(error);
  const errorStr = String(error).toLowerCase();

  // Connection errors
  if (
    errorStr.includes('econnrefused') ||
    errorStr.includes('enotfound') ||
    errorStr.includes('econnreset') ||
    errorStr.includes('socket hang up') ||
    errorStr.includes('network')
  ) {
    return new ConnectionError(message, context);
  }

  // Timeout errors
  if (
    errorStr.includes('timeout') ||
    errorStr.includes('timed out') ||
    errorStr.includes('etimedout')
  ) {
    return new TimeoutError(message, context);
  }

  // Query errors
  if (
    errorStr.includes('search_phase_execution') ||
    errorStr.includes('query_shard') ||
    errorStr.includes('parsing_exception') ||
    errorStr.includes('illegal_argument')
  ) {
    return new QueryError(message, context);
  }

  // Index errors
  if (
    errorStr.includes('mapper_parsing') ||
    errorStr.includes('version_conflict') ||
    errorStr.includes('index_not_found') ||
    errorStr.includes('bulk')
  ) {
    return new IndexError(message, context);
  }

  // Default to generic rollup error
  return new RollupError(message, 'UNKNOWN_ERROR', true, context);
}

// ------------------------------------------------------------
// RETRY LOGIC
// ------------------------------------------------------------

export interface RetryOptions {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  onRetry?: (attempt: number, error: RollupError) => void;
}

const DEFAULT_RETRY_OPTIONS: RetryOptions = {
  maxRetries: 3,
  baseDelayMs: 1000,
  maxDelayMs: 30000,
};

/**
 * Execute a function with retry logic
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: Partial<RetryOptions> = {},
  context: Record<string, unknown> = {}
): Promise<T> {
  const opts = { ...DEFAULT_RETRY_OPTIONS, ...options };
  let lastError: RollupError | null = null;

  for (let attempt = 1; attempt <= opts.maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = classifyError(error, { ...context, attempt });

      // Don't retry non-retryable errors
      if (!lastError.retryable) {
        throw lastError;
      }

      // Don't retry on last attempt
      if (attempt === opts.maxRetries) {
        throw lastError;
      }

      // Calculate delay with exponential backoff + jitter
      const delay = Math.min(
        opts.baseDelayMs * Math.pow(2, attempt - 1) + Math.random() * 1000,
        opts.maxDelayMs
      );

      // Notify about retry
      if (opts.onRetry) {
        opts.onRetry(attempt, lastError);
      }

      await sleep(delay);
    }
  }

  throw lastError || new RollupError('Retry failed', 'RETRY_EXHAUSTED', false, context);
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ------------------------------------------------------------
// ERROR REPORTING
// ------------------------------------------------------------

export interface ErrorReport {
  timestamp: string;
  errorCode: string;
  errorType: string;
  message: string;
  retryable: boolean;
  context: Record<string, unknown>;
  stack?: string;
}

/**
 * Create an error report for logging/alerting
 */
export function createErrorReport(error: unknown): ErrorReport {
  const rollupError = error instanceof RollupError
    ? error
    : classifyError(error);

  return {
    timestamp: new Date().toISOString(),
    errorCode: rollupError.code,
    errorType: rollupError.name,
    message: rollupError.message,
    retryable: rollupError.retryable,
    context: rollupError.context,
    stack: rollupError.stack,
  };
}
