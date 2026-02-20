/**
 * ============================================================
 * LOG FIELD MAPPINGS
 * ============================================================
 * 
 * Maps our internal names to actual OpenSearch field paths.
 * 
 * These were discovered from the obs-logs-dev index mapping.
 * If your field names change, update them here.
 */

export const FIELDS = {
  // --------------------------------------------------------
  // TIMESTAMP (used for time filtering)
  // --------------------------------------------------------
  // This is the PRIMARY field used to filter logs by time
  // Using 'time' (OpenTelemetry log time) instead of 
  // 'log.attributes.timestamp' for accurate hourly filtering
  timestamp: 'time',

  // --------------------------------------------------------
  // IDENTITY FIELDS (who made the request)
  // --------------------------------------------------------
  orgId: 'log.attributes.organization_id',
  orgName: 'log.attributes.organization_name',
  applicationId: 'log.attributes.application_id',
  applicationName: 'log.attributes.application_name',
  agentId: 'log.attributes.gen_ai_agent_id',
  agentName: 'log.attributes.agent_name',

  // --------------------------------------------------------
  // SESSION TRACKING
  // --------------------------------------------------------
  requestId: 'log.attributes.request_id',
  sessionId: 'log.attributes.session_id',
  conversationId: 'log.attributes.conversation_id',

  // --------------------------------------------------------
  // PERFORMANCE METRICS
  // --------------------------------------------------------
  latencyMs: 'log.attributes.latency_ms',           // Total request latency
  modelLatencyMs: 'log.attributes.model_latency_ms', // Just the model call
  durationSeconds: 'log.attributes.duration_seconds',

  // --------------------------------------------------------
  // VOLUME METRICS
  // --------------------------------------------------------
  bytesIn: 'log.attributes.bytes_in',
  bytesOut: 'log.attributes.bytes_out',
  inputTokens: 'log.attributes.input_tokens',
  outputTokens: 'log.attributes.output_tokens',

  // --------------------------------------------------------
  // MODEL INFO
  // --------------------------------------------------------
  modelName: 'log.attributes.model_name',
  modelProvider: 'log.attributes.model_provider',
  modelFamily: 'log.attributes.model_family',

  // --------------------------------------------------------
  // HTTP INFO
  // --------------------------------------------------------
  httpRoute: 'log.attributes.http_route',
  httpMethod: 'log.attributes.http_method',
  httpStatusCode: 'log.attributes.http_status_code',

  // --------------------------------------------------------
  // RAG (Retrieval Augmented Generation)
  // --------------------------------------------------------
  // New unified RAG field containing nested JSON with retrieved_items array
  // Each item has: retrieved_id, retrieved_score, retrieval_mode, doc_types_used, sources_used
  aiRag: 'log.attributes.ai_rag',

  // --------------------------------------------------------
  // POLICY (allow/block decisions)
  // --------------------------------------------------------
  policyDecision: 'log.attributes.policy_decision',

  // --------------------------------------------------------
  // PROMPT METRICS
  // --------------------------------------------------------
  promptLengthWords: 'log.attributes.prompt_length_words',
  promptLengthChars: 'log.attributes.prompt_length_chars',

  // --------------------------------------------------------
  // TOOLS (agent tool invocations)
  // --------------------------------------------------------
  // JSON array string e.g. "[]", "["email","slack"]"
  toolsInvoked: 'log.attributes.tools_invoked',

  // --------------------------------------------------------
  // SURFACE / CALL TYPE (e.g. llm, tool, etc.)
  // --------------------------------------------------------
  surfaceCategory: 'log.attributes.surface_category',

  // --------------------------------------------------------
  // AUTH TYPE (e.g. oauth, api_key, basic_auth, aws_sigv4, gcp_auth, others)
  // --------------------------------------------------------
  authType: 'log.attributes.auth_type',

  // --------------------------------------------------------
  // INFRASTRUCTURE
  // --------------------------------------------------------
  deploymentEnvironment: 'log.attributes.deployment_environment',
};

/**
 * Fields that are stored as 'keyword' but contain numbers.
 * These need special handling (painless script) for aggregations.
 */
export const KEYWORD_NUMBER_FIELDS: string[] = [];
