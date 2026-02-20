/**
 * ============================================================
 * TOKEN METRICS
 * ============================================================
 * 
 * Functions for calculating LLM token usage.
 */

import { FIELDS } from '../../config/fields';

/**
 * INPUT TOKENS
 * 
 * Total tokens sent to the model (prompt tokens).
 */
export function getInputTokensAggregation(): Record<string, unknown> {
  return {
    sum: { field: FIELDS.inputTokens },
  };
}

export function extractInputTokens(bucket: Record<string, unknown>): number {
  const agg = bucket.total_input_tokens as { value?: number } | undefined;
  return Math.round(agg?.value || 0);
}

/**
 * OUTPUT TOKENS
 * 
 * Total tokens received from the model (completion tokens).
 */
export function getOutputTokensAggregation(): Record<string, unknown> {
  return {
    sum: { field: FIELDS.outputTokens },
  };
}

export function extractOutputTokens(bucket: Record<string, unknown>): number {
  const agg = bucket.total_output_tokens as { value?: number } | undefined;
  return Math.round(agg?.value || 0);
}

/**
 * TOTAL TOKENS
 * 
 * Combined input + output tokens.
 */
export function calculateTotalTokens(inputTokens: number, outputTokens: number): number {
  return inputTokens + outputTokens;
}
