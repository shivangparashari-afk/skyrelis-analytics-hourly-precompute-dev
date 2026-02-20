/**
 * ============================================================
 * TRANSFORM AGGREGATION RESULTS
 * ============================================================
 * 
 * Converts OpenSearch aggregation buckets into rollup documents.
 * 
 * Each metric extraction is defined in its own function in the
 * metrics/ folder. To change how a metric is extracted, edit
 * the corresponding function there.
 */

import { AfterKey } from './query-builder';

// Import all extraction functions
import {
  // Counts
  extractRequestCount,
  extractErrorCount,
  extractSessionCount,
  extractConversationCount,
  extractLlmCallsCount,
  extractToolsCallsCount,
  extractSaasCallsCount,
  extractWebMsgCallsCount,
  extractOthersCallsCount,
  extractAuthTypeOauth,
  extractAuthTypeApiKey,
  extractAuthTypeBasicAuth,
  extractAuthTypeAwsSigv4,
  extractAuthTypeGcpAuth,
  extractAuthTypeOthers,
  // Volume
  extractBytesIn,
  extractBytesOut,
  calculateTotalBytes,
  // Tokens
  extractInputTokens,
  extractOutputTokens,
  calculateTotalTokens,
  // Latency
  extractTotalLatency,
  extractModelLatency,
  extractDuration,
  extractMinLatency,
  extractMaxLatency,
  // Prompt
  extractPromptWords,
  extractPromptChars,
  // RAG
  extractRagChunks,
  extractRagRequestCount,
  extractTopRagSources,
  calculateAverageRagScoreFromSources,
  RagSourceStats,
  // Policy
  extractPolicyAllowCount,
  extractPolicyBlockCount,
  // Breakdowns
  extractRoutesBreakdown,
  extractModelsBreakdown,
  extractProvidersBreakdown,
  extractRagModesBreakdown,
  extractStatusCodesBreakdown,
  extractToolsNamesUsedBreakdown,
  RouteBreakdown,
  ModelBreakdown,
  // Identity
  extractOrgName,
  extractApplicationName,
  extractAgentId,
  extractDeploymentEnv,
} from './metrics';

// ------------------------------------------------------------
// TYPES
// ------------------------------------------------------------

/**
 * A single rollup document (what we save to the rollup index)
 */
export interface RollupDocument {
  // Identifiers
  doc_id: string;
  hour_bucket: string;

  // Who
  org_id: string;
  org_name: string;
  application_id: string;
  application_name: string;
  agent_name: string;
  agent_id: string;
  deployment_environment: string;

  // Counts
  request_count: number;
  error_count: number;
  session_count: number;
  conversation_count: number;
  llm_calls_count: number;
   tools_calls_count: number;
   saas_calls_count: number;
   web_msg_calls_count: number;
   others_calls_count: number;
  auth_type_oauth: number;
  auth_type_api_key: number;
  auth_type_basic_auth: number;
  auth_type_aws_sigv4: number;
  auth_type_gcp_auth: number;
  auth_type_others: number;

  // Volume
  total_bytes_in: number;
  total_bytes_out: number;
  total_bytes: number;

  // Tokens
  total_input_tokens: number;
  total_output_tokens: number;
  total_tokens: number;

  // Latency
  total_latency_ms: number;
  total_model_latency_ms: number;
  total_duration_seconds: number;
  min_latency_ms: number | null;
  max_latency_ms: number | null;

  // Prompt
  total_prompt_words: number;
  total_prompt_chars: number;

  // RAG
  total_rag_chunks: number;
  rag_request_count: number;
  top_rag_sources: RagSourceStats[];  // Each doc has: doc_id, doc_type, source, retrieval_mode, count, average_score
  average_rag_score: number | null;

  // Policy
  policy_allow_count: number;
  policy_block_count: number;

  // Breakdowns
  routes: Record<string, RouteBreakdown>;
  models: Record<string, ModelBreakdown>;
  providers: Record<string, number>;
  rag_modes: Record<string, number>;
  status_codes: Record<string, number>;
  tools_names_used: Record<string, number>;

  // Metadata
  created_at: string;
}

/**
 * Result of transforming aggregation response
 */
export interface TransformResult {
  documents: RollupDocument[];
  afterKey?: AfterKey;
}

// ------------------------------------------------------------
// MAIN TRANSFORM FUNCTION
// ------------------------------------------------------------

/**
 * Transform OpenSearch aggregation response into rollup documents
 */
export function transformResponse(
  response: Record<string, unknown>,
  hourBucket: string
): TransformResult {

  const aggs = response.aggregations as Record<string, unknown> | undefined;
  const hourlyRollup = aggs?.hourly_rollup as Record<string, unknown> | undefined;
  const buckets = (hourlyRollup?.buckets || []) as Array<Record<string, unknown>>;
  const afterKey = hourlyRollup?.after_key as AfterKey | undefined;

  const documents = buckets.map(bucket => transformBucket(bucket, hourBucket));

  return { documents, afterKey };
}

// ------------------------------------------------------------
// TRANSFORM A SINGLE BUCKET
// ------------------------------------------------------------

function transformBucket(
  bucket: Record<string, unknown>,
  hourBucket: string
): RollupDocument {

  // ========================================
  // STEP 1: Extract grouping keys
  // ========================================
  const key = bucket.key as Record<string, unknown>;
  const orgId = getString(key.org_id);
  const applicationId = getString(key.application_id);
  const agentName = getString(key.agent_name);

  // ========================================
  // STEP 2: Create unique document ID
  // ========================================
  const docId = createDocId(orgId, applicationId, agentName, hourBucket);

  // ========================================
  // STEP 3: Extract identity (names)
  // ========================================
  const orgName = extractOrgName(bucket, orgId);
  const applicationName = extractApplicationName(bucket, applicationId);
  const agentId = extractAgentId(bucket);
  const deploymentEnv = extractDeploymentEnv(bucket);

  // ========================================
  // STEP 4: Extract counts
  // ========================================
  const requestCount = extractRequestCount(bucket);
  const errorCount = extractErrorCount(bucket);
  const sessionCount = extractSessionCount(bucket);
  const conversationCount = extractConversationCount(bucket);
  const llmCallsCount = extractLlmCallsCount(bucket);
  const toolsCallsCount = extractToolsCallsCount(bucket);
  const saasCallsCount = extractSaasCallsCount(bucket);
  const webMsgCallsCount = extractWebMsgCallsCount(bucket);
  const othersCallsCount = extractOthersCallsCount(bucket);
  const authTypeOauth = extractAuthTypeOauth(bucket);
  const authTypeApiKey = extractAuthTypeApiKey(bucket);
  const authTypeBasicAuth = extractAuthTypeBasicAuth(bucket);
  const authTypeAwsSigv4 = extractAuthTypeAwsSigv4(bucket);
  const authTypeGcpAuth = extractAuthTypeGcpAuth(bucket);
  const authTypeOthers = extractAuthTypeOthers(bucket);

  // ========================================
  // STEP 5: Extract volume
  // ========================================
  const bytesIn = extractBytesIn(bucket);
  const bytesOut = extractBytesOut(bucket);
  const totalBytes = calculateTotalBytes(bytesIn, bytesOut);

  // ========================================
  // STEP 6: Extract tokens
  // ========================================
  const inputTokens = extractInputTokens(bucket);
  const outputTokens = extractOutputTokens(bucket);
  const totalTokens = calculateTotalTokens(inputTokens, outputTokens);

  // ========================================
  // STEP 7: Extract latency
  // ========================================
  const totalLatency = extractTotalLatency(bucket);
  const modelLatency = extractModelLatency(bucket);
  const duration = extractDuration(bucket);
  const minLatency = extractMinLatency(bucket);
  const maxLatency = extractMaxLatency(bucket);

  // ========================================
  // STEP 8: Extract prompt metrics
  // ========================================
  const promptWords = extractPromptWords(bucket);
  const promptChars = extractPromptChars(bucket);

  // ========================================
  // STEP 9: Extract RAG metrics
  // ========================================
  const ragChunks = extractRagChunks(bucket);
  const ragRequestCount = extractRagRequestCount(bucket);
  const topRagSources = extractTopRagSources(bucket);
  // Use pre-extracted sources to avoid duplicate processing
  const averageRagScore = calculateAverageRagScoreFromSources(topRagSources);

  // ========================================
  // STEP 10: Extract policy metrics
  // ========================================
  const policyAllowCount = extractPolicyAllowCount(bucket);
  const policyBlockCount = extractPolicyBlockCount(bucket);

  // ========================================
  // STEP 11: Extract breakdowns
  // ========================================
  const routes = extractRoutesBreakdown(bucket);
  const models = extractModelsBreakdown(bucket);
  const providers = extractProvidersBreakdown(bucket);
  const ragModes = extractRagModesBreakdown(bucket);
  const statusCodes = extractStatusCodesBreakdown(bucket);
  const toolsNamesUsed = extractToolsNamesUsedBreakdown(bucket);

  // ========================================
  // STEP 12: Build final document
  // ========================================
  return {
    doc_id: docId,
    hour_bucket: hourBucket,

    org_id: orgId,
    org_name: orgName,
    application_id: applicationId,
    application_name: applicationName,
    agent_name: agentName,
    agent_id: agentId,
    deployment_environment: deploymentEnv,

    request_count: requestCount,
    error_count: errorCount,
    session_count: sessionCount,
    conversation_count: conversationCount,
    llm_calls_count: llmCallsCount,
    tools_calls_count: toolsCallsCount,
    saas_calls_count: saasCallsCount,
    web_msg_calls_count: webMsgCallsCount,
    others_calls_count: othersCallsCount,
    auth_type_oauth: authTypeOauth,
    auth_type_api_key: authTypeApiKey,
    auth_type_basic_auth: authTypeBasicAuth,
    auth_type_aws_sigv4: authTypeAwsSigv4,
    auth_type_gcp_auth: authTypeGcpAuth,
    auth_type_others: authTypeOthers,

    total_bytes_in: bytesIn,
    total_bytes_out: bytesOut,
    total_bytes: totalBytes,

    total_input_tokens: inputTokens,
    total_output_tokens: outputTokens,
    total_tokens: totalTokens,

    total_latency_ms: totalLatency,
    total_model_latency_ms: modelLatency,
    total_duration_seconds: duration,
    min_latency_ms: minLatency,
    max_latency_ms: maxLatency,

    total_prompt_words: promptWords,
    total_prompt_chars: promptChars,

    total_rag_chunks: ragChunks,
    rag_request_count: ragRequestCount,
    top_rag_sources: topRagSources,
    average_rag_score: averageRagScore,

    policy_allow_count: policyAllowCount,
    policy_block_count: policyBlockCount,

    routes,
    models,
    providers,
    rag_modes: ragModes,
    status_codes: statusCodes,
    tools_names_used: toolsNamesUsed,

    created_at: new Date().toISOString(),
  };
}

// ------------------------------------------------------------
// HELPERS
// ------------------------------------------------------------

function getString(value: unknown): string {
  if (value === null || value === undefined || value === 'null') {
    return 'unknown';
  }
  return String(value);
}

function createDocId(orgId: string, appId: string, agent: string, hour: string): string {
  const safeAgent = agent.replace(/[^a-zA-Z0-9]/g, '_');
  const safeHour = hour.replace(/[^0-9T]/g, '');
  return `${orgId}_${appId}_${safeAgent}_${safeHour}`;
}
