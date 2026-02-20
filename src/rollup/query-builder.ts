/**
 * ============================================================
 * ROLLUP QUERY BUILDER
 * ============================================================
 * 
 * Builds the OpenSearch aggregation query for hourly rollups.
 * 
 * Each metric aggregation is defined in its own function in the
 * metrics/ folder. To change how a metric is calculated, edit
 * the corresponding function there.
 */

import { FIELDS } from '../config/fields';
import { PROCESSING } from '../config/settings';
import { TimeRange } from '../utils/time';

// Import all aggregation builders
import {
  // Counts
  getErrorCountAggregation,
  getSessionCountAggregation,
  getConversationCountAggregation,
  getLlmCallsCountAggregation,
  getToolsCallsCountAggregation,
  getSaasCallsCountAggregation,
  getWebMsgCallsCountAggregation,
  getOthersCallsCountAggregation,
  getAuthTypeOauthAggregation,
  getAuthTypeApiKeyAggregation,
  getAuthTypeBasicAuthAggregation,
  getAuthTypeAwsSigv4Aggregation,
  getAuthTypeGcpAuthAggregation,
  getAuthTypeOthersAggregation,
  // Volume
  getBytesInAggregation,
  getBytesOutAggregation,
  // Tokens
  getInputTokensAggregation,
  getOutputTokensAggregation,
  // Latency
  getTotalLatencyAggregation,
  getModelLatencyAggregation,
  getDurationAggregation,
  getMinLatencyAggregation,
  getMaxLatencyAggregation,
  // Prompt
  getPromptWordsAggregation,
  getPromptCharsAggregation,
  // RAG
  getRagChunksAggregation,
  getRagRequestCountAggregation,
  getTopRagSourcesAggregation,
  getTopRagScoresAggregation,
  getRagSourcesWithScoresAggregation,
  // Policy
  getPolicyAllowAggregation,
  getPolicyBlockAggregation,
  // Breakdowns
  getRoutesAggregation,
  getModelsAggregation,
  getProvidersAggregation,
  getRagModesAggregation,
  getStatusCodesAggregation,
  getToolsNamesUsedAggregation,
  // Identity
  getOrgNameAggregation,
  getApplicationNameAggregation,
  getAgentIdAggregation,
  getDeploymentEnvAggregation,
} from './metrics';

/**
 * Pagination key for fetching next page of results
 */
export interface AfterKey {
  org_id: string;
  application_id: string;
  agent_name: string;
}

/**
 * Build the aggregation query
 * 
 * @param timeRange - The hour to process (start and end time)
 * @param afterKey - For pagination (optional)
 */
export function buildQuery(
  timeRange: TimeRange,
  afterKey?: AfterKey
): Record<string, unknown> {

  return {
    // Don't return raw documents, only aggregation results
    size: 0,

    // ========================================
    // FILTER: Only logs in this time range
    // ========================================
    query: {
      bool: {
        filter: [
          {
            range: {
              [FIELDS.timestamp]: {
                gte: timeRange.start.toISOString(),
                lt: timeRange.end.toISOString(),
              },
            },
          },
        ],
      },
    },

    // ========================================
    // AGGREGATIONS
    // ========================================
    aggs: {
      hourly_rollup: {
        // Group by org + app + agent
        composite: {
          size: PROCESSING.pageSize,
          sources: [
            { org_id: { terms: { field: FIELDS.orgId, missing_bucket: true } } },
            { application_id: { terms: { field: FIELDS.applicationId, missing_bucket: true } } },
            { agent_name: { terms: { field: FIELDS.agentName, missing_bucket: true } } },
          ],
          // Pagination
          ...(afterKey ? { after: afterKey } : {}),
        },

        // All metric aggregations
        aggs: buildAllAggregations(),
      },
    },
  };
}

/**
 * Build all metric aggregations
 * 
 * Each function returns the aggregation definition for that metric.
 * To change how a metric is calculated, edit the function in metrics/
 */
function buildAllAggregations(): Record<string, unknown> {
  return {
    // ----------------------------------------
    // IDENTITY (names for display)
    // ----------------------------------------
    org_name: getOrgNameAggregation(),
    application_name: getApplicationNameAggregation(),
    agent_id: getAgentIdAggregation(),
    deployment_env: getDeploymentEnvAggregation(),

    // ----------------------------------------
    // COUNTS
    // ----------------------------------------
    error_count: getErrorCountAggregation(),
    session_count: getSessionCountAggregation(),
    conversation_count: getConversationCountAggregation(),
    llm_calls_count: getLlmCallsCountAggregation(),
    tools_calls_count: getToolsCallsCountAggregation(),
    saas_calls_count: getSaasCallsCountAggregation(),
    web_msg_calls_count: getWebMsgCallsCountAggregation(),
    others_calls_count: getOthersCallsCountAggregation(),
    auth_type_oauth: getAuthTypeOauthAggregation(),
    auth_type_api_key: getAuthTypeApiKeyAggregation(),
    auth_type_basic_auth: getAuthTypeBasicAuthAggregation(),
    auth_type_aws_sigv4: getAuthTypeAwsSigv4Aggregation(),
    auth_type_gcp_auth: getAuthTypeGcpAuthAggregation(),
    auth_type_others: getAuthTypeOthersAggregation(),

    // ----------------------------------------
    // VOLUME
    // ----------------------------------------
    total_bytes_in: getBytesInAggregation(),
    total_bytes_out: getBytesOutAggregation(),

    // ----------------------------------------
    // TOKENS
    // ----------------------------------------
    total_input_tokens: getInputTokensAggregation(),
    total_output_tokens: getOutputTokensAggregation(),

    // ----------------------------------------
    // LATENCY
    // ----------------------------------------
    total_latency_ms: getTotalLatencyAggregation(),
    total_model_latency_ms: getModelLatencyAggregation(),
    total_duration_seconds: getDurationAggregation(),
    min_latency_ms: getMinLatencyAggregation(),
    max_latency_ms: getMaxLatencyAggregation(),

    // ----------------------------------------
    // PROMPT
    // ----------------------------------------
    total_prompt_words: getPromptWordsAggregation(),
    total_prompt_chars: getPromptCharsAggregation(),

    // ----------------------------------------
    // RAG (from ai_rag JSON field)
    // Extracts: source IDs, scores, retrieval modes, doc types, sources
    // ----------------------------------------
    total_rag_chunks: getRagChunksAggregation(),
    rag_request_count: getRagRequestCountAggregation(),
    // Primary aggregation for RAG sources with all details
    top_rag_sources: getTopRagSourcesAggregation(),
    // Kept for compatibility
    rag_sources_with_scores: getRagSourcesWithScoresAggregation(),
    top_rag_scores: getTopRagScoresAggregation(),

    // ----------------------------------------
    // POLICY
    // ----------------------------------------
    policy_allow_count: getPolicyAllowAggregation(),
    policy_block_count: getPolicyBlockAggregation(),

    // ----------------------------------------
    // BREAKDOWNS
    // ----------------------------------------
    routes: getRoutesAggregation(),
    models: getModelsAggregation(),
    providers: getProvidersAggregation(),
    rag_modes: getRagModesAggregation(),
    status_codes: getStatusCodesAggregation(),
    tools_names_used: getToolsNamesUsedAggregation(),
  };
}
