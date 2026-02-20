/**
 * ============================================================
 * POLICY METRICS
 * ============================================================
 * 
 * Functions for calculating policy decision metrics.
 */

import { FIELDS } from '../../config/fields';

/**
 * POLICY ALLOW COUNT
 * 
 * Number of requests that were allowed by policy.
 */
export function getPolicyAllowAggregation(): Record<string, unknown> {
  return {
    filter: {
      term: { [FIELDS.policyDecision]: 'allow' },
    },
  };
}

export function extractPolicyAllowCount(bucket: Record<string, unknown>): number {
  const agg = bucket.policy_allow_count as { doc_count?: number } | undefined;
  return agg?.doc_count || 0;
}

/**
 * POLICY BLOCK COUNT
 * 
 * Number of requests that were blocked by policy.
 */
export function getPolicyBlockAggregation(): Record<string, unknown> {
  return {
    filter: {
      term: { [FIELDS.policyDecision]: 'block' },
    },
  };
}

export function extractPolicyBlockCount(bucket: Record<string, unknown>): number {
  const agg = bucket.policy_block_count as { doc_count?: number } | undefined;
  return agg?.doc_count || 0;
}

/**
 * BLOCK RATE
 * 
 * Percentage of requests that were blocked.
 */
export function calculateBlockRate(blockCount: number, totalRequests: number): number | null {
  if (totalRequests === 0) return null;
  return Math.round((blockCount / totalRequests) * 1000) / 10;  // 1 decimal %
}
