/**
 * ============================================================
 * BREAKDOWN METRICS
 * ============================================================
 * 
 * Functions for calculating breakdown/grouping metrics.
 * These show distribution across different dimensions.
 */

import { FIELDS } from '../../config/fields';

// ------------------------------------------------------------
// TYPES
// ------------------------------------------------------------

export interface RouteBreakdown {
  count: number;
  latency: number;
  errors: number;
}

export interface ModelBreakdown {
  count: number;
  input_tokens: number;
  output_tokens: number;
  latency: number;
}

// ------------------------------------------------------------
// ROUTES BREAKDOWN
// ------------------------------------------------------------

/**
 * ROUTES
 * 
 * Breakdown by HTTP route (endpoint).
 * Shows count, latency, and errors per route.
 * 
 * size: Max number of routes to return (default: 100)
 */
export function getRoutesAggregation(size: number = 100): Record<string, unknown> {
  return {
    terms: { field: FIELDS.httpRoute, size },
    aggs: {
      latency: { sum: { field: FIELDS.latencyMs } },
      errors: {
        filter: {
          range: { [FIELDS.httpStatusCode]: { gte: 400 } },
        },
      },
    },
  };
}

export function extractRoutesBreakdown(
  bucket: Record<string, unknown>
): Record<string, RouteBreakdown> {
  const result: Record<string, RouteBreakdown> = {};
  const agg = bucket.routes as { buckets?: Array<Record<string, unknown>> } | undefined;

  for (const b of agg?.buckets || []) {
    const key = String(b.key || 'unknown');
    const latencyAgg = b.latency as { value?: number } | undefined;
    const errorsAgg = b.errors as { doc_count?: number } | undefined;

    result[key] = {
      count: (b.doc_count as number) || 0,
      latency: Math.round(latencyAgg?.value || 0),
      errors: errorsAgg?.doc_count || 0,
    };
  }

  return result;
}

// ------------------------------------------------------------
// MODELS BREAKDOWN
// ------------------------------------------------------------

/**
 * MODELS
 * 
 * Breakdown by model name.
 * Shows count, tokens, and latency per model.
 * 
 * size: Max number of models to return (default: 50)
 */
export function getModelsAggregation(size: number = 50): Record<string, unknown> {
  return {
    terms: { field: FIELDS.modelName, size },
    aggs: {
      input_tokens: { sum: { field: FIELDS.inputTokens } },
      output_tokens: { sum: { field: FIELDS.outputTokens } },
      latency: { sum: { field: FIELDS.latencyMs } },
    },
  };
}

export function extractModelsBreakdown(
  bucket: Record<string, unknown>
): Record<string, ModelBreakdown> {
  const result: Record<string, ModelBreakdown> = {};
  const agg = bucket.models as { buckets?: Array<Record<string, unknown>> } | undefined;

  for (const b of agg?.buckets || []) {
    const key = String(b.key || 'unknown');
    const inputAgg = b.input_tokens as { value?: number } | undefined;
    const outputAgg = b.output_tokens as { value?: number } | undefined;
    const latencyAgg = b.latency as { value?: number } | undefined;

    result[key] = {
      count: (b.doc_count as number) || 0,
      input_tokens: Math.round(inputAgg?.value || 0),
      output_tokens: Math.round(outputAgg?.value || 0),
      latency: Math.round(latencyAgg?.value || 0),
    };
  }

  return result;
}

// ------------------------------------------------------------
// PROVIDERS BREAKDOWN
// ------------------------------------------------------------

/**
 * PROVIDERS
 * 
 * Breakdown by model provider (OpenAI, Anthropic, etc.).
 */
export function getProvidersAggregation(size: number = 20): Record<string, unknown> {
  return {
    terms: { field: FIELDS.modelProvider, size },
  };
}

export function extractProvidersBreakdown(
  bucket: Record<string, unknown>
): Record<string, number> {
  return extractSimpleBreakdown(bucket, 'providers');
}

// ------------------------------------------------------------
// RAG MODES BREAKDOWN
// ------------------------------------------------------------

/**
 * RAG MODES
 * 
 * Breakdown by RAG retrieval mode (keyword, semantic, hybrid).
 * Now extracted from the ai_rag JSON field using a script.
 */
export function getRagModesAggregation(size: number = 10): Record<string, unknown> {
  return {
    terms: {
      script: {
        lang: 'painless',
        source: `
          def field = doc['${FIELDS.aiRag}'];
          if (field.size() == 0) return '';
          def value = field.value;
          if (value == null || value == '') return '';
          int idx = value.indexOf('"retrieval_mode"');
          if (idx == -1) return '';
          int start = value.indexOf(':', idx) + 1;
          int end = value.indexOf(',', start);
          if (end == -1) end = value.indexOf('}', start);
          if (start > 0 && end > start) {
            def mode = value.substring(start, end).replace('"', '').replace('\\\\', '').trim();
            return mode;
          }
          return '';
        `,
      },
      size,
      min_doc_count: 1,
    },
  };
}

export function extractRagModesBreakdown(
  bucket: Record<string, unknown>
): Record<string, number> {
  return extractSimpleBreakdown(bucket, 'rag_modes');
}

// ------------------------------------------------------------
// STATUS CODES BREAKDOWN
// ------------------------------------------------------------

/**
 * STATUS CODES
 * 
 * Breakdown by HTTP status code.
 */
export function getStatusCodesAggregation(size: number = 20): Record<string, unknown> {
  return {
    terms: { field: FIELDS.httpStatusCode, size },
  };
}

export function extractStatusCodesBreakdown(
  bucket: Record<string, unknown>
): Record<string, number> {
  return extractSimpleBreakdown(bucket, 'status_codes');
}

// ------------------------------------------------------------
// TOOLS INVOKED BREAKDOWN (NO Painless scripts)
// ------------------------------------------------------------

/**
 * TOOLS NAMES USED
 *
 * We aggregate on the raw string field `log.attributes.tools_invoked`
 * using a simple terms aggregation. Each unique string looks like:
 *   "[]"
 *   "["email","slack"]"
 *
 * In the transform step we parse each string in TypeScript and
 * turn it into a map of tool -> count for the hour.
 */
export function getToolsNamesUsedAggregation(size: number = 100): Record<string, unknown> {
  return {
    terms: {
      field: FIELDS.toolsInvoked,
      size,
      exclude: ['', '[]', '[ ]'],
    },
  };
}

export function extractToolsNamesUsedBreakdown(
  bucket: Record<string, unknown>
): Record<string, number> {
  const result: Record<string, number> = {};

  const agg = bucket.tools_names_used as {
    buckets?: Array<{ key: unknown; doc_count: number }>;
  } | undefined;

  if (!agg?.buckets) {
    return result;
  }

  for (const b of agg.buckets) {
    const raw = String(b.key || '').trim();
    const docCount = b.doc_count || 0;
    if (!raw || raw === '[]') continue;

    const tools = parseToolsArray(raw);
    for (const tool of tools) {
      result[tool] = (result[tool] || 0) + docCount;
    }
  }

  return result;
}

/**
 * Parse tools array string into a list of tool names.
 *
 * Handles:
 * - JSON arrays: '["email","slack"]'
 * - Single values: '"email"' or 'email'
 * - Comma-separated: 'email, slack'
 */
function parseToolsArray(value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '[]') return [];

  // JSON array
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .map(v => String(v).trim())
          .filter(v => v.length > 0 && v !== 'null');
      }
    } catch {
      // fall through to other formats
    }
  }

  // Comma-separated list
  if (trimmed.includes(',')) {
    return trimmed
      .split(',')
      .map(s => s.trim().replace(/^"|"$/g, ''))
      .filter(s => s.length > 0);
  }

  // Single value
  return [trimmed.replace(/^"|"$/g, '')].filter(s => s.length > 0);
}

// ------------------------------------------------------------
// HELPER
// ------------------------------------------------------------

function extractSimpleBreakdown(
  bucket: Record<string, unknown>,
  key: string
): Record<string, number> {
  const result: Record<string, number> = {};
  const agg = bucket[key] as { buckets?: Array<{ key: unknown; doc_count: number }> } | undefined;

  for (const b of agg?.buckets || []) {
    const k = String(b.key || 'unknown');
    result[k] = b.doc_count || 0;
  }

  return result;
}
