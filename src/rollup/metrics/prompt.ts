/**
 * ============================================================
 * PROMPT METRICS
 * ============================================================
 * 
 * Functions for calculating prompt size metrics.
 */

import { FIELDS } from '../../config/fields';

/**
 * PROMPT WORDS
 * 
 * Total words across all prompts.
 */
export function getPromptWordsAggregation(): Record<string, unknown> {
  return {
    sum: { field: FIELDS.promptLengthWords },
  };
}

export function extractPromptWords(bucket: Record<string, unknown>): number {
  const agg = bucket.total_prompt_words as { value?: number } | undefined;
  return Math.round(agg?.value || 0);
}

/**
 * PROMPT CHARACTERS
 * 
 * Total characters across all prompts.
 */
export function getPromptCharsAggregation(): Record<string, unknown> {
  return {
    sum: { field: FIELDS.promptLengthChars },
  };
}

export function extractPromptChars(bucket: Record<string, unknown>): number {
  const agg = bucket.total_prompt_chars as { value?: number } | undefined;
  return Math.round(agg?.value || 0);
}

/**
 * AVERAGE PROMPT LENGTH (words)
 * 
 * Calculated from total words / request count.
 */
export function calculateAveragePromptWords(totalWords: number, requestCount: number): number | null {
  if (requestCount === 0) return null;
  return Math.round(totalWords / requestCount);
}
