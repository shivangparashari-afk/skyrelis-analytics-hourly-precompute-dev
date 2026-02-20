/**
 * ============================================================
 * OPENSEARCH CLIENT
 * ============================================================
 * 
 * Handles all communication with OpenSearch:
 * - Connection (AWS IAM or basic auth)
 * - Running queries
 * - Bulk indexing documents
 */

import { Client } from '@opensearch-project/opensearch';
import { AwsSigv4Signer } from '@opensearch-project/opensearch/aws';
import { defaultProvider } from '@aws-sdk/credential-provider-node';
import { OPENSEARCH, PROCESSING } from '../config/settings';
import { logger } from '../utils/logger';

// ------------------------------------------------------------
// CLIENT SETUP
// ------------------------------------------------------------

let client: Client | null = null;

/**
 * Get OpenSearch client (creates one if needed)
 */
export function getClient(): Client {
  if (!client) {
    client = createClient();
  }
  return client;
}

/**
 * Create new OpenSearch client
 */
function createClient(): Client {
  const protocol = OPENSEARCH.useSsl ? 'https' : 'http';
  const node = `${protocol}://${OPENSEARCH.host}:${OPENSEARCH.port}`;

  if (OPENSEARCH.useAwsAuth) {
    // AWS IAM authentication
    logger.info('Connecting to OpenSearch with AWS IAM auth');
    
    return new Client({
      ...AwsSigv4Signer({
        region: OPENSEARCH.awsRegion,
        service: 'es',
        getCredentials: () => defaultProvider()(),
      }),
      node,
      ssl: { rejectUnauthorized: OPENSEARCH.verifyCerts },
    });
  } else {
    // Basic authentication
    logger.info('Connecting to OpenSearch with basic auth');
    
    return new Client({
      node,
      auth: {
        username: OPENSEARCH.username,
        password: OPENSEARCH.password,
      },
      ssl: { rejectUnauthorized: OPENSEARCH.verifyCerts },
    });
  }
}

// ------------------------------------------------------------
// HEALTH CHECK
// ------------------------------------------------------------

/**
 * Check if OpenSearch is reachable
 */
export async function healthCheck(): Promise<boolean> {
  try {
    const response = await getClient().cluster.health({});
    const status = response.body.status;
    logger.info(`OpenSearch cluster health: ${status}`);
    return status === 'green' || status === 'yellow';
  } catch (error) {
    logger.error(`Health check failed: ${error}`);
    return false;
  }
}

// ------------------------------------------------------------
// INDEX MANAGEMENT
// ------------------------------------------------------------

/**
 * Create index if it doesn't exist
 */
export async function ensureIndexExists(
  indexName: string,
  mapping?: Record<string, unknown>
): Promise<boolean> {
  try {
    const exists = await getClient().indices.exists({ index: indexName });
    
    if (exists.body) {
      logger.info(`Index ${indexName} already exists`);
      return true;
    }

    logger.info(`Creating index ${indexName}`);
    await getClient().indices.create({
      index: indexName,
      body: mapping || getDefaultMapping(),
    });
    
    logger.info(`Index ${indexName} created`);
    return true;
  } catch (error: unknown) {
    if (String(error).includes('resource_already_exists')) {
      return true;
    }
    logger.error(`Failed to create index: ${error}`);
    return false;
  }
}

// ------------------------------------------------------------
// QUERY EXECUTION
// ------------------------------------------------------------

/**
 * Run an aggregation query
 */
export async function runAggregation(
  index: string,
  query: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const response = await getClient().search(
    { index, body: query },
    { requestTimeout: PROCESSING.queryTimeoutMs }
  );
  return response.body as Record<string, unknown>;
}

// ------------------------------------------------------------
// BULK INDEXING
// ------------------------------------------------------------

export interface BulkResult {
  success: number;
  failed: number;
  errors: string[];
}

/**
 * Bulk index documents
 */
export async function bulkIndex(
  index: string,
  documents: Array<{ id: string; data: Record<string, unknown> }>
): Promise<BulkResult> {
  if (documents.length === 0) {
    return { success: 0, failed: 0, errors: [] };
  }

  logger.info(`Indexing ${documents.length} documents to ${index}`);

  let success = 0;
  let failed = 0;
  const errors: string[] = [];

  // Process in batches
  for (let i = 0; i < documents.length; i += PROCESSING.bulkBatchSize) {
    const batch = documents.slice(i, i + PROCESSING.bulkBatchSize);
    const batchNum = Math.floor(i / PROCESSING.bulkBatchSize) + 1;
    
    // Build bulk request
    const body: Array<Record<string, unknown>> = [];
    for (const doc of batch) {
      body.push({ index: { _index: index, _id: doc.id } });
      body.push(doc.data);
    }

    // Execute with retry
    for (let attempt = 0; attempt < PROCESSING.maxRetries; attempt++) {
      try {
        const response = await getClient().bulk({ body, refresh: false });
        
        // Count results
        for (const item of response.body.items) {
          if (item.index.status >= 200 && item.index.status < 300) {
            success++;
          } else {
            failed++;
            errors.push(item.index.error?.reason || 'Unknown error');
          }
        }
        break;  // Success, exit retry loop
        
      } catch (error) {
        logger.warn(`Batch ${batchNum} attempt ${attempt + 1} failed: ${error}`);
        if (attempt === PROCESSING.maxRetries - 1) {
          failed += batch.length;
          errors.push(String(error));
        } else {
          await sleep(PROCESSING.retryDelayMs * (attempt + 1));
        }
      }
    }
  }

  logger.info(`Bulk index complete: ${success} success, ${failed} failed`);
  return { success, failed, errors };
}

/**
 * Refresh index to make documents searchable
 */
export async function refreshIndex(index: string): Promise<void> {
  try {
    await getClient().indices.refresh({ index });
  } catch (error) {
    logger.warn(`Failed to refresh index: ${error}`);
  }
}

// ------------------------------------------------------------
// HELPERS
// ------------------------------------------------------------

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function getDefaultMapping(): Record<string, unknown> {
  return {
    settings: {
      number_of_shards: 2,
      number_of_replicas: 1,
    },
    mappings: {
      properties: {
        doc_id: { type: 'keyword' },
        hour_bucket: { type: 'date' },
        org_id: { type: 'keyword' },
        org_name: { type: 'keyword' },
        application_id: { type: 'keyword' },
        application_name: { type: 'keyword' },
        agent_name: { type: 'keyword' },
        request_count: { type: 'long' },
        error_count: { type: 'long' },
        total_latency_ms: { type: 'long' },
        total_tokens: { type: 'long' },
        llm_calls_count: { type: 'long' },
        tools_calls_count: { type: 'long' },
        saas_calls_count: { type: 'long' },
        web_msg_calls_count: { type: 'long' },
        others_calls_count: { type: 'long' },
        auth_type_oauth: { type: 'long' },
        auth_type_api_key: { type: 'long' },
        auth_type_basic_auth: { type: 'long' },
        auth_type_aws_sigv4: { type: 'long' },
        auth_type_gcp_auth: { type: 'long' },
        auth_type_others: { type: 'long' },
        // Map of tool name -> count for the hour
        tools_names_used: { type: 'object' },
      },
    },
  };
}
