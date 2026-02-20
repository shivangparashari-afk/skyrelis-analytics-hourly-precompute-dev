/**
 * ============================================================
 * COUNT METRICS
 * ============================================================
 * 
 * Functions for calculating count-based metrics.
 * Edit any function here to change how that metric is calculated.
 */

import { FIELDS } from '../../config/fields';

/**
 * REQUEST COUNT
 * 
 * Total number of requests (logs) in this hour.
 * This is simply the doc_count from the bucket.
 */
export function getRequestCountAggregation(): null {
  // No aggregation needed - we use doc_count directly
  return null;
}

export function extractRequestCount(bucket: Record<string, unknown>): number {
  return (bucket.doc_count as number) || 0;
}

/**
 * ERROR COUNT
 * 
 * Number of requests with HTTP status >= 400.
 * 
 * To change error definition (e.g., only 5xx errors):
 *   Change: { gte: 400 } → { gte: 500 }
 */
export function getErrorCountAggregation(): Record<string, unknown> {
  return {
    filter: {
      range: {
        [FIELDS.httpStatusCode]: { gte: 400 },
      },
    },
  };
}

export function extractErrorCount(bucket: Record<string, unknown>): number {
  const agg = bucket.error_count as { doc_count?: number } | undefined;
  return agg?.doc_count || 0;
}

/**
 * SESSION COUNT
 * 
 * Number of unique sessions.
 * Uses cardinality aggregation (approximate count).
 * 
 * precision_threshold: Higher = more accurate but more memory
 */
export function getSessionCountAggregation(): Record<string, unknown> {
  return {
    cardinality: {
      field: FIELDS.sessionId,
      precision_threshold: 10000,
    },
  };
}

export function extractSessionCount(bucket: Record<string, unknown>): number {
  const agg = bucket.session_count as { value?: number } | undefined;
  return Math.round(agg?.value || 0);
}

/**
 * CONVERSATION COUNT
 * 
 * Number of unique conversations.
 */
export function getConversationCountAggregation(): Record<string, unknown> {
  return {
    cardinality: {
      field: FIELDS.conversationId,
      precision_threshold: 10000,
    },
  };
}

export function extractConversationCount(bucket: Record<string, unknown>): number {
  const agg = bucket.conversation_count as { value?: number } | undefined;
  return Math.round(agg?.value || 0);
}

/**
 * LLM CALLS COUNT
 *
 * Number of requests where log.attributes.surface_category = "llm".
 */
export function getLlmCallsCountAggregation(): Record<string, unknown> {
  return {
    filter: {
      term: {
        [FIELDS.surfaceCategory]: 'llm',
      },
    },
  };
}

export function extractLlmCallsCount(bucket: Record<string, unknown>): number {
  const agg = bucket.llm_calls_count as { doc_count?: number } | undefined;
  return agg?.doc_count || 0;
}

/**
 * TOOLS CALLS COUNT
 *
 * Requests where surface_category = "tools".
 */
export function getToolsCallsCountAggregation(): Record<string, unknown> {
  return {
    filter: {
      term: {
        [FIELDS.surfaceCategory]: 'tools',
      },
    },
  };
}

export function extractToolsCallsCount(bucket: Record<string, unknown>): number {
  const agg = bucket.tools_calls_count as { doc_count?: number } | undefined;
  return agg?.doc_count || 0;
}

/**
 * SAAS CALLS COUNT
 *
 * Requests where surface_category = "saas".
 */
export function getSaasCallsCountAggregation(): Record<string, unknown> {
  return {
    filter: {
      term: {
        [FIELDS.surfaceCategory]: 'saas',
      },
    },
  };
}

export function extractSaasCallsCount(bucket: Record<string, unknown>): number {
  const agg = bucket.saas_calls_count as { doc_count?: number } | undefined;
  return agg?.doc_count || 0;
}

/**
 * WEB MSG CALLS COUNT
 *
 * Requests where surface_category = "web_msg".
 */
export function getWebMsgCallsCountAggregation(): Record<string, unknown> {
  return {
    filter: {
      term: {
        [FIELDS.surfaceCategory]: 'web_msg',
      },
    },
  };
}

export function extractWebMsgCallsCount(bucket: Record<string, unknown>): number {
  const agg = bucket.web_msg_calls_count as { doc_count?: number } | undefined;
  return agg?.doc_count || 0;
}

/**
 * OTHERS CALLS COUNT
 *
 * Requests where surface_category = "others".
 */
export function getOthersCallsCountAggregation(): Record<string, unknown> {
  return {
    filter: {
      term: {
        [FIELDS.surfaceCategory]: 'others',
      },
    },
  };
}

export function extractOthersCallsCount(bucket: Record<string, unknown>): number {
  const agg = bucket.others_calls_count as { doc_count?: number } | undefined;
  return agg?.doc_count || 0;
}

// ------------------------------------------------------------
// AUTH TYPE COUNTS (log.attributes.auth_type)
// ------------------------------------------------------------

function makeAuthTypeAggregation(value: string): Record<string, unknown> {
  return {
    filter: {
      term: {
        [FIELDS.authType]: value,
      },
    },
  };
}

function makeAuthTypeExtractor(aggKey: string): (bucket: Record<string, unknown>) => number {
  return (bucket: Record<string, unknown>) => {
    const agg = bucket[aggKey] as { doc_count?: number } | undefined;
    return agg?.doc_count || 0;
  };
}

export function getAuthTypeOauthAggregation(): Record<string, unknown> {
  return makeAuthTypeAggregation('oauth');
}
export function extractAuthTypeOauth(bucket: Record<string, unknown>): number {
  return makeAuthTypeExtractor('auth_type_oauth')(bucket);
}

export function getAuthTypeApiKeyAggregation(): Record<string, unknown> {
  return makeAuthTypeAggregation('api_key');
}
export function extractAuthTypeApiKey(bucket: Record<string, unknown>): number {
  return makeAuthTypeExtractor('auth_type_api_key')(bucket);
}

export function getAuthTypeBasicAuthAggregation(): Record<string, unknown> {
  return makeAuthTypeAggregation('basic_auth');
}
export function extractAuthTypeBasicAuth(bucket: Record<string, unknown>): number {
  return makeAuthTypeExtractor('auth_type_basic_auth')(bucket);
}

export function getAuthTypeAwsSigv4Aggregation(): Record<string, unknown> {
  return makeAuthTypeAggregation('aws_sigv4');
}
export function extractAuthTypeAwsSigv4(bucket: Record<string, unknown>): number {
  return makeAuthTypeExtractor('auth_type_aws_sigv4')(bucket);
}

export function getAuthTypeGcpAuthAggregation(): Record<string, unknown> {
  return makeAuthTypeAggregation('gcp_auth');
}
export function extractAuthTypeGcpAuth(bucket: Record<string, unknown>): number {
  return makeAuthTypeExtractor('auth_type_gcp_auth')(bucket);
}

export function getAuthTypeOthersAggregation(): Record<string, unknown> {
  return makeAuthTypeAggregation('others');
}
export function extractAuthTypeOthers(bucket: Record<string, unknown>): number {
  return makeAuthTypeExtractor('auth_type_others')(bucket);
}
