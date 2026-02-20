/**
 * ============================================================
 * APPLICATION SETTINGS
 * ============================================================
 * 
 * All configuration in one place.
 * Edit this file to change OpenSearch connection, indices, etc.
 */

import dotenv from 'dotenv';
dotenv.config();

// ------------------------------------------------------------
// OPENSEARCH CONNECTION
// ------------------------------------------------------------
export const OPENSEARCH = {
  // Your OpenSearch endpoint (without https://)
  host: process.env.OPENSEARCH_HOST || 'vpc-obs-dev-rub4kd7dm65qft74723t7f4nlq.us-east-1.es.amazonaws.com',
  port: parseInt(process.env.OPENSEARCH_PORT || '443', 10),

  // Authentication
  useAwsAuth: process.env.OPENSEARCH_USE_AWS_AUTH !== 'false',  // Default: true
  awsRegion: process.env.AWS_REGION || 'us-east-1',

  // For non-AWS OpenSearch (basic auth)
  username: process.env.OPENSEARCH_USERNAME || '',
  password: process.env.OPENSEARCH_PASSWORD || '',

  // SSL settings
  useSsl: process.env.OPENSEARCH_USE_SSL !== 'false',  // Default: true
  verifyCerts: process.env.OPENSEARCH_VERIFY_CERTS === 'true',  // Default: false
};

// ------------------------------------------------------------
// INDEX NAMES
// ------------------------------------------------------------
export const INDICES = {
  // Where we READ logs from
  sourceLogs: process.env.RAW_LOGS_INDEX_PATTERN || 'obs-logs-dev',

  // Where we WRITE hourly rollups to
  hourlyRollup: process.env.HOURLY_ROLLUP_INDEX || 'skyrelis-hourly-test',

  // Future: daily and weekly rollups
  dailyRollup: process.env.DAILY_ROLLUP_INDEX || 'obs-rollup-daily',
  weeklyRollup: process.env.WEEKLY_ROLLUP_INDEX || 'obs-rollup-weekly',
};

// ------------------------------------------------------------
// PROCESSING SETTINGS
// ------------------------------------------------------------
export const PROCESSING = {
  // How many groups to fetch per page (max: 10000)
  pageSize: parseInt(process.env.COMPOSITE_PAGE_SIZE || '5000', 10),

  // How many documents to index at once
  bulkBatchSize: parseInt(process.env.BULK_BATCH_SIZE || '500', 10),

  // Retry settings for failed operations
  maxRetries: parseInt(process.env.BULK_MAX_RETRIES || '3', 10),
  retryDelayMs: parseInt(process.env.BULK_RETRY_DELAY_MS || '2000', 10),

  // Query timeout (2 minutes)
  queryTimeoutMs: parseInt(process.env.QUERY_TIMEOUT_MS || '120000', 10),

  // Maximum pages to fetch (safety limit)
  // 1000 pages * 5000 per page = 5 million unique combinations max
  maxPages: parseInt(process.env.MAX_PAGES || '1000', 10),

  // Stream mode: index documents as we fetch them (better for high volume)
  // Instead of collecting all docs in memory first
  streamMode: process.env.STREAM_MODE !== 'false',  // Default: true

  // Delay between pages (ms) - helps prevent overwhelming OpenSearch
  pageFetchDelayMs: parseInt(process.env.PAGE_FETCH_DELAY_MS || '100', 10),
};

// ------------------------------------------------------------
// HIGH VOLUME SETTINGS
// ------------------------------------------------------------
export const HIGH_VOLUME = {
  // If more than this many groups, switch to streaming mode
  streamThreshold: parseInt(process.env.STREAM_THRESHOLD || '10000', 10),

  // Memory warning threshold (groups in memory)
  memoryWarningThreshold: parseInt(process.env.MEMORY_WARNING_THRESHOLD || '50000', 10),

  // Circuit breaker: stop if error rate exceeds this %
  maxErrorRate: parseFloat(process.env.MAX_ERROR_RATE || '10'),

  // Progress logging interval (every N groups)
  progressInterval: parseInt(process.env.PROGRESS_INTERVAL || '10000', 10),
};

// ------------------------------------------------------------
// LOGGING
// ------------------------------------------------------------
export const LOGGING = {
  level: process.env.LOG_LEVEL || 'info',
};

// ------------------------------------------------------------
// PRINT CURRENT CONFIG (for debugging)
// ------------------------------------------------------------
export function printConfig(): void {
  console.log('\n========================================');
  console.log('CURRENT CONFIGURATION');
  console.log('========================================');
  console.log('\nOpenSearch:');
  console.log(`  Host: ${OPENSEARCH.host}`);
  console.log(`  Port: ${OPENSEARCH.port}`);
  console.log(`  AWS Auth: ${OPENSEARCH.useAwsAuth}`);
  console.log(`  Region: ${OPENSEARCH.awsRegion}`);
  console.log('\nIndices:');
  console.log(`  Source (read from): ${INDICES.sourceLogs}`);
  console.log(`  Target (write to):  ${INDICES.hourlyRollup}`);
  console.log('\nProcessing:');
  console.log(`  Page size: ${PROCESSING.pageSize}`);
  console.log(`  Bulk batch: ${PROCESSING.bulkBatchSize}`);
  console.log(`  Stream mode: ${PROCESSING.streamMode}`);
  console.log('\nHigh Volume:');
  console.log(`  Stream threshold: ${HIGH_VOLUME.streamThreshold}`);
  console.log(`  Max error rate: ${HIGH_VOLUME.maxErrorRate}%`);
  console.log('========================================\n');
}
