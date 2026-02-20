/**
 * ============================================================
 * LATENCY METRICS
 * ============================================================
 * 
 * Functions for calculating latency/performance metrics.
 */

import { FIELDS } from '../../config/fields';

/**
 * TOTAL LATENCY (ms)
 * 
 * Sum of all request latencies in milliseconds.
 * Divide by request_count to get average.
 */
export function getTotalLatencyAggregation(): Record<string, unknown> {
  return {
    sum: { field: FIELDS.latencyMs },
  };
}

export function extractTotalLatency(bucket: Record<string, unknown>): number {
  const agg = bucket.total_latency_ms as { value?: number } | undefined;
  return Math.round(agg?.value || 0);
}

/**
 * MODEL LATENCY (ms)
 * 
 * Sum of just the model call latencies (excludes network overhead).
 */
export function getModelLatencyAggregation(): Record<string, unknown> {
  return {
    sum: { field: FIELDS.modelLatencyMs },
  };
}

export function extractModelLatency(bucket: Record<string, unknown>): number {
  const agg = bucket.total_model_latency_ms as { value?: number } | undefined;
  return Math.round(agg?.value || 0);
}

/**
 * DURATION (seconds)
 * 
 * Sum of request durations in seconds.
 * Note: This is a float, not rounded.
 */
export function getDurationAggregation(): Record<string, unknown> {
  return {
    sum: { field: FIELDS.durationSeconds },
  };
}

export function extractDuration(bucket: Record<string, unknown>): number {
  const agg = bucket.total_duration_seconds as { value?: number } | undefined;
  return agg?.value || 0;  // Keep as float
}

/**
 * MIN LATENCY (ms)
 * 
 * Fastest request in this hour.
 */
export function getMinLatencyAggregation(): Record<string, unknown> {
  return {
    min: { field: FIELDS.latencyMs },
  };
}

export function extractMinLatency(bucket: Record<string, unknown>): number | null {
  const agg = bucket.min_latency_ms as { value?: number | null } | undefined;
  if (agg?.value === null || agg?.value === undefined) {
    return null;
  }
  return Math.round(agg.value);
}

/**
 * MAX LATENCY (ms)
 * 
 * Slowest request in this hour.
 */
export function getMaxLatencyAggregation(): Record<string, unknown> {
  return {
    max: { field: FIELDS.latencyMs },
  };
}

export function extractMaxLatency(bucket: Record<string, unknown>): number | null {
  const agg = bucket.max_latency_ms as { value?: number | null } | undefined;
  if (agg?.value === null || agg?.value === undefined) {
    return null;
  }
  return Math.round(agg.value);
}

/**
 * AVERAGE LATENCY (ms)
 * 
 * Calculated from total latency / request count.
 */
export function calculateAverageLatency(totalLatency: number, requestCount: number): number | null {
  if (requestCount === 0) return null;
  return Math.round(totalLatency / requestCount);
}
