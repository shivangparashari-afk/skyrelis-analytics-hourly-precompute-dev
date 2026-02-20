/**
 * ============================================================
 * VOLUME METRICS
 * ============================================================
 * 
 * Functions for calculating data volume metrics.
 */

import { FIELDS } from '../../config/fields';

/**
 * BYTES IN
 * 
 * Total bytes received (input).
 */
export function getBytesInAggregation(): Record<string, unknown> {
  return {
    sum: { field: FIELDS.bytesIn },
  };
}

export function extractBytesIn(bucket: Record<string, unknown>): number {
  const agg = bucket.total_bytes_in as { value?: number } | undefined;
  return Math.round(agg?.value || 0);
}

/**
 * BYTES OUT
 * 
 * Total bytes sent (output).
 */
export function getBytesOutAggregation(): Record<string, unknown> {
  return {
    sum: { field: FIELDS.bytesOut },
  };
}

export function extractBytesOut(bucket: Record<string, unknown>): number {
  const agg = bucket.total_bytes_out as { value?: number } | undefined;
  return Math.round(agg?.value || 0);
}

/**
 * TOTAL BYTES
 * 
 * Combined bytes in + bytes out.
 * Calculated from extracted values, not a separate aggregation.
 */
export function calculateTotalBytes(bytesIn: number, bytesOut: number): number {
  return bytesIn + bytesOut;
}
