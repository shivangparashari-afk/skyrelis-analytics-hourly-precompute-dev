/**
 * ============================================================
 * RAG (Retrieval Augmented Generation) METRICS
 * ============================================================
 * 
 * Tracks which knowledge base documents are retrieved most often
 * along with their scores, retrieval modes, document types, and sources.
 * 
 * NEW DATA FORMAT IN LOGS (log.attributes.ai_rag):
 * {
 *   "retrieved_items": [
 *     "{\"doc_types_used\":\"[\\\"text\\\"]\",\"retrieved_id\":\"chunk_0\",\"retrieved_score\":1.0,\"retrieval_mode\":\"keyword\",\"sources_used\":\"[\\\"internal\\\"]\"}"
 *   ]
 * }
 * 
 * OUTPUT:
 *   top_rag_sources: [
 *     { 
 *       source_id: "chunk_0", 
 *       count: 50, 
 *       average_score: 0.92,
 *       retrieval_modes: { "keyword": 40, "semantic": 10 },
 *       doc_types: { "text": 45, "pdf": 5 },
 *       sources: { "internal": 50 }
 *     },
 *     ...
 *   ]
 */

import { FIELDS } from '../../config/fields';
import { logger } from '../../utils/logger';

// ------------------------------------------------------------
// TYPES
// ------------------------------------------------------------

export interface RagSourceStats {
  doc_id: string;              // Document identifier (retrieved_id)
  doc_name: string;            // Document name
  doc_type: string;            // Document type (text, pdf, image, etc.)
  source: string;              // Source (internal, external, etc.)
  retrieval_mode: string;      // Retrieval mode (keyword, semantic, hybrid)
  embedding_model: string;     // Embedding model used (if any)
  count: number;               // Number of times this document was retrieved
  total_score: number;         // Sum of similarity scores
  average_score: number;       // Average similarity score
  percentage: number;          // Percentage of total retrievals
}

interface ParsedRagItem {
  retrieved_id: string;
  retrieved_score: number;
  retrieval_mode: string;
  doc_name: string;
  doc_type_used: string;
  source_used: string;
  embedding_model: string;
}

// ------------------------------------------------------------
// RAG CHUNKS COUNT
// ------------------------------------------------------------

/**
 * Count RAG chunks using scripted aggregation
 * Parses the ai_rag JSON and counts retrieved_items
 */
export function getRagChunksAggregation(): Record<string, unknown> {
  return {
    sum: {
      script: {
        lang: 'painless',
        source: `
          def field = doc['${FIELDS.aiRag}'];
          if (field.size() == 0) return 0;
          def value = field.value;
          if (value == null || value == '') return 0;
          try {
            int startIdx = value.indexOf('"retrieved_items"');
            if (startIdx == -1) return 0;
            int count = 0;
            int idx = 0;
            while ((idx = value.indexOf('"retrieved_id"', idx)) != -1) {
              count++;
              idx++;
            }
            return count;
          } catch (Exception e) {
            return 0;
          }
        `,
      },
    },
  };
}

export function extractRagChunks(bucket: Record<string, unknown>): number {
  const agg = bucket.total_rag_chunks as { value?: number } | undefined;
  return Math.round(agg?.value || 0);
}

// ------------------------------------------------------------
// RAG REQUEST COUNT
// ------------------------------------------------------------

/**
 * Count requests that have RAG data
 */
export function getRagRequestCountAggregation(): Record<string, unknown> {
  return {
    filter: {
      exists: { field: FIELDS.aiRag },
    },
  };
}

export function extractRagRequestCount(bucket: Record<string, unknown>): number {
  const agg = bucket.rag_request_count as { doc_count?: number } | undefined;
  return agg?.doc_count || 0;
}

// ------------------------------------------------------------
// RAG SOURCES AGGREGATIONS
// ------------------------------------------------------------

/**
 * Get raw ai_rag field values for processing
 */
export function getTopRagSourcesAggregation(size: number = 500): Record<string, unknown> {
  return {
    terms: {
      field: FIELDS.aiRag,
      size,
      min_doc_count: 1,
    },
  };
}

/**
 * Kept for backward compatibility - not used with new format
 */
export function getTopRagScoresAggregation(_size: number = 100): Record<string, unknown> {
  return {
    terms: {
      field: FIELDS.aiRag,
      size: 1,
      min_doc_count: 1,
    },
  };
}

/**
 * Combined aggregation - same as top_rag_sources for new format
 */
export function getRagSourcesWithScoresAggregation(size: number = 500): Record<string, unknown> {
  return {
    terms: {
      field: FIELDS.aiRag,
      size,
      min_doc_count: 1,
    },
  };
}

// ------------------------------------------------------------
// RAG MODES AGGREGATION (for breakdown)
// ------------------------------------------------------------

/**
 * Get RAG retrieval modes breakdown using scripted aggregation
 */
export function getRagModesFromAiRagAggregation(size: number = 10): Record<string, unknown> {
  return {
    terms: {
      script: {
        lang: 'painless',
        source: `
          def field = doc['${FIELDS.aiRag}'];
          if (field.size() == 0) return '';
          def value = field.value;
          if (value == null || value == '') return '';
          def modes = new ArrayList();
          int idx = 0;
          while ((idx = value.indexOf('"retrieval_mode"', idx)) != -1) {
            int start = value.indexOf(':', idx) + 1;
            int end = value.indexOf(',', start);
            if (end == -1) end = value.indexOf('}', start);
            if (start > 0 && end > start) {
              def mode = value.substring(start, end).replace('"', '').replace('\\\\', '').trim();
              if (mode.length() > 0 && !modes.contains(mode)) {
                modes.add(mode);
              }
            }
            idx = end;
          }
          return modes.size() > 0 ? modes.get(0) : '';
        `,
      },
      size,
      min_doc_count: 1,
    },
  };
}

// ------------------------------------------------------------
// EXTRACTION
// ------------------------------------------------------------

/**
 * Extract top RAG sources with their details from new ai_rag format
 * 
 * CALCULATION LOGIC:
 * - Each OpenSearch bucket represents a unique ai_rag JSON value
 * - doc_count = number of logs with that exact ai_rag value
 * - Each ai_rag contains multiple retrieved_items (documents)
 * - For each document: count += doc_count, totalScore += score * doc_count
 * - This gives us weighted totals that can be properly averaged later
 * 
 * AVERAGE SCORE FORMULA:
 * - average_score = total_score / count
 * - This is a weighted average where each retrieval contributes equally
 */
export function extractTopRagSources(
  bucket: Record<string, unknown>,
  topN: number = 20
): RagSourceStats[] {

  const ragAgg = bucket.top_rag_sources as {
    buckets?: Array<{ key: string; doc_count: number }>;
  } | undefined;

  const combinedAgg = bucket.rag_sources_with_scores as {
    buckets?: Array<{ key: string; doc_count: number }>;
  } | undefined;

  const aggBuckets = ragAgg?.buckets || combinedAgg?.buckets || [];
  
  if (aggBuckets.length === 0) {
    logger.info('No RAG source data found');
    return [];
  }

  logger.info(`Processing ${aggBuckets.length} RAG aggregation buckets`);

  // Map to accumulate stats per document ID
  const stats = new Map<string, {
    count: number;           // Total times this doc was retrieved
    totalScore: number;      // Sum of (score * count) for weighted average
    docName: string;         // Document name (use most recent)
    embeddingModel: string;  // Embedding model (use most recent)
    retrievalModeCounts: Record<string, number>;
    docTypeCounts: Record<string, number>;
    sourceCounts: Record<string, number>;
  }>();
  
  // Track total document retrievals (not log count, but actual doc retrievals)
  let totalDocRetrievals = 0;

  for (const aggBucket of aggBuckets) {
    if (!aggBucket.key || aggBucket.key === '') continue;

    const logCount = aggBucket.doc_count || 0;
    const items = parseAiRagField(aggBucket.key);

    if (items.length === 0) continue;

    for (const item of items) {
      if (!item.retrieved_id || item.retrieved_id === '') continue;

      const existing = stats.get(item.retrieved_id) || {
        count: 0,
        totalScore: 0,
        docName: '',
        embeddingModel: '',
        retrievalModeCounts: {},
        docTypeCounts: {},
        sourceCounts: {},
      };

      // Each log with this ai_rag value retrieved this document once
      // So count increases by logCount (number of logs)
      existing.count += logCount;
      
      // Weighted score: score * number of times it occurred
      // This allows proper averaging later: avg = totalScore / count
      existing.totalScore += item.retrieved_score * logCount;

      // Store doc_name and embedding_model (use latest non-empty value)
      if (item.doc_name) {
        existing.docName = item.doc_name;
      }
      if (item.embedding_model) {
        existing.embeddingModel = item.embedding_model;
      }

      // Track retrieval mode counts for determining primary mode
      if (item.retrieval_mode) {
        existing.retrievalModeCounts[item.retrieval_mode] = 
          (existing.retrievalModeCounts[item.retrieval_mode] || 0) + logCount;
      }

      // Track doc type counts (now singular field)
      if (item.doc_type_used) {
        existing.docTypeCounts[item.doc_type_used] = 
          (existing.docTypeCounts[item.doc_type_used] || 0) + logCount;
      }

      // Track source counts (now singular field)
      if (item.source_used) {
        existing.sourceCounts[item.source_used] = 
          (existing.sourceCounts[item.source_used] || 0) + logCount;
      }

      stats.set(item.retrieved_id, existing);
      totalDocRetrievals += logCount;
    }
  }

  logger.info(`Extracted ${stats.size} unique RAG sources from ${totalDocRetrievals} total document retrievals`);

  return buildResults(stats, totalDocRetrievals, topN);
}

/**
 * Get the most common value from a counts map
 */
function getMostCommon(counts: Record<string, number>): string | null {
  let maxCount = 0;
  let maxKey: string | null = null;
  
  for (const [key, count] of Object.entries(counts)) {
    if (count > maxCount) {
      maxCount = count;
      maxKey = key;
    }
  }
  
  return maxKey;
}

/**
 * Parse the ai_rag JSON field into structured items
 * 
 * ACTUAL DATA FORMAT:
 * {
 *   "rag_enabled": true,
 *   "retrieved_items": "[{\"retrieved_id\":\"chunk_0\",\"retrieved_score\":1.0,\"source_used\":\"internal\",\"retrieval_mode\":\"keyword\",\"doc_name\":\"0\",\"doc_type_used\":\"text\",\"embedding_model\":\"\"}]"
 * }
 */
function parseAiRagField(value: string): ParsedRagItem[] {
  if (!value || value.trim() === '') {
    return [];
  }

  try {
    const parsed = JSON.parse(value);
    
    // Check if RAG is enabled
    if (parsed.rag_enabled === false) {
      return [];
    }
    
    // retrieved_items can be a JSON string or array
    let retrievedItems: unknown[];
    if (typeof parsed.retrieved_items === 'string') {
      try {
        retrievedItems = JSON.parse(parsed.retrieved_items);
      } catch (e) {
        logger.debug(`Failed to parse retrieved_items string: ${parsed.retrieved_items.substring(0, 100)}`);
        return [];
      }
    } else if (Array.isArray(parsed.retrieved_items)) {
      retrievedItems = parsed.retrieved_items;
    } else {
      return [];
    }

    if (!Array.isArray(retrievedItems)) {
      return [];
    }

    const items: ParsedRagItem[] = [];

    for (const itemData of retrievedItems) {
      try {
        // Item can be a string (needs parsing) or object
        const item = typeof itemData === 'string' ? JSON.parse(itemData) : itemData;
        
        items.push({
          retrieved_id: String(item.retrieved_id || ''),
          retrieved_score: parseFloat(item.retrieved_score) || 0,
          retrieval_mode: String(item.retrieval_mode || ''),
          doc_name: String(item.doc_name || ''),
          doc_type_used: String(item.doc_type_used || 'unknown'),
          source_used: String(item.source_used || 'unknown'),
          embedding_model: String(item.embedding_model || ''),
        });
      } catch (e) {
        logger.debug(`Failed to parse RAG item: ${String(itemData).substring(0, 100)}`);
      }
    }

    return items;
  } catch (e) {
    logger.debug(`Failed to parse ai_rag field: ${value.substring(0, 100)}`);
    return [];
  }
}

/**
 * Build sorted results with all details
 * 
 * FORMULA VERIFICATION:
 * - total_score: Sum of (score * count) - used for re-aggregation
 * - average_score: total_score / count - weighted average
 * - percentage: (doc_count / total_retrievals) * 100
 */
function buildResults(
  stats: Map<string, {
    count: number;
    totalScore: number;
    docName: string;
    embeddingModel: string;
    retrievalModeCounts: Record<string, number>;
    docTypeCounts: Record<string, number>;
    sourceCounts: Record<string, number>;
  }>,
  totalRetrievals: number,
  topN: number
): RagSourceStats[] {

  if (stats.size === 0) return [];

  const results = Array.from(stats.entries())
    .map(([docId, data]) => {
      // Determine primary values (most common) for each document
      const docType = getMostCommon(data.docTypeCounts) || 'unknown';
      const source = getMostCommon(data.sourceCounts) || 'unknown';
      const retrievalMode = getMostCommon(data.retrievalModeCounts) || 'unknown';
      
      return {
        doc_id: docId,
        doc_name: data.docName || docId,
        doc_type: docType,
        source: source,
        retrieval_mode: retrievalMode,
        embedding_model: data.embeddingModel || '',
        count: data.count,
        // Keep total_score for re-aggregation in analytics-aggregator
        // Formula: total_score = sum(score_i * count_i)
        total_score: Math.round(data.totalScore * 100) / 100,
        // Weighted average: avg = total_score / count
        average_score: data.count > 0
          ? Math.round((data.totalScore / data.count) * 100) / 100
          : 0,
        // Percentage of total document retrievals
        percentage: totalRetrievals > 0
          ? Math.round((data.count / totalRetrievals) * 1000) / 10
          : 0,
      };
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, topN);

  return results;
}

// ------------------------------------------------------------
// AVERAGE RAG SCORE
// ------------------------------------------------------------

/**
 * Calculate average RAG score from already-extracted sources
 * 
 * NOTE: This should be called with the already-extracted top_rag_sources
 * to avoid duplicate processing. The transform.ts should pass the 
 * pre-computed sources.
 * 
 * FORMULA: weighted_avg = sum(total_score) / sum(count)
 * This is mathematically correct because:
 *   total_score = sum(score_i * count_i) for each source
 *   So: sum(total_score) / sum(count) = weighted average across all sources
 */
export function calculateAverageRagScoreFromSources(sources: RagSourceStats[]): number | null {
  if (sources.length === 0) return null;

  let totalScore = 0;
  let totalCount = 0;

  for (const source of sources) {
    totalScore += source.total_score;
    totalCount += source.count;
  }

  if (totalCount === 0) return null;
  return Math.round((totalScore / totalCount) * 100) / 100;
}

/**
 * @deprecated Use calculateAverageRagScoreFromSources with pre-extracted sources
 * This function re-extracts sources which is inefficient
 */
export function extractAverageRagScore(bucket: Record<string, unknown>): number | null {
  const sources = extractTopRagSources(bucket, 100);
  return calculateAverageRagScoreFromSources(sources);
}

// ------------------------------------------------------------
// CALCULATED METRICS
// ------------------------------------------------------------

export function calculateAverageChunksPerRequest(
  totalChunks: number,
  ragRequestCount: number
): number | null {
  if (ragRequestCount === 0) return null;
  return Math.round((totalChunks / ragRequestCount) * 10) / 10;
}

export function calculateRagUsageRate(
  ragRequestCount: number,
  totalRequests: number
): number | null {
  if (totalRequests === 0) return null;
  return Math.round((ragRequestCount / totalRequests) * 1000) / 10;
}
