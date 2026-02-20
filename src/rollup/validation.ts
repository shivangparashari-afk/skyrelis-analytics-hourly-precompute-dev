/**
 * ============================================================
 * DATA VALIDATION
 * ============================================================
 * 
 * Validates rollup documents before indexing.
 * Ensures data integrity and catches issues early.
 */

import { RollupDocument } from './transform';
import { ValidationError } from '../utils/errors';
import { logger } from '../utils/logger';

// ------------------------------------------------------------
// VALIDATION RESULT
// ------------------------------------------------------------

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

// ------------------------------------------------------------
// DOCUMENT VALIDATION
// ------------------------------------------------------------

/**
 * Validate a rollup document before indexing
 */
export function validateDocument(doc: RollupDocument): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Required fields
  if (!doc.doc_id || doc.doc_id.trim() === '') {
    errors.push('doc_id is required');
  }

  if (!doc.hour_bucket || doc.hour_bucket.trim() === '') {
    errors.push('hour_bucket is required');
  }

  if (!doc.org_id || doc.org_id === 'unknown') {
    warnings.push('org_id is missing or unknown');
  }

  if (!doc.application_id || doc.application_id === 'unknown') {
    warnings.push('application_id is missing or unknown');
  }

  // Numeric validations
  if (doc.request_count < 0) {
    errors.push('request_count cannot be negative');
  }

  if (doc.error_count < 0) {
    errors.push('error_count cannot be negative');
  }

  if (doc.error_count > doc.request_count) {
    warnings.push('error_count exceeds request_count');
  }

  if (doc.total_bytes < 0) {
    errors.push('total_bytes cannot be negative');
  }

  if (doc.total_tokens < 0) {
    errors.push('total_tokens cannot be negative');
  }

  if (doc.total_latency_ms < 0) {
    errors.push('total_latency_ms cannot be negative');
  }

  // Date validation
  try {
    const hourDate = new Date(doc.hour_bucket);
    if (isNaN(hourDate.getTime())) {
      errors.push('hour_bucket is not a valid date');
    }
  } catch {
    errors.push('hour_bucket is not a valid date');
  }

  // Consistency checks
  if (doc.total_bytes !== doc.total_bytes_in + doc.total_bytes_out) {
    warnings.push('total_bytes does not match sum of bytes_in and bytes_out');
  }

  if (doc.total_tokens !== doc.total_input_tokens + doc.total_output_tokens) {
    warnings.push('total_tokens does not match sum of input and output tokens');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Validate a batch of documents
 * Returns only valid documents and logs issues
 */
export function validateBatch(
  documents: RollupDocument[],
  hourBucket: string
): { valid: RollupDocument[]; invalid: RollupDocument[] } {
  const valid: RollupDocument[] = [];
  const invalid: RollupDocument[] = [];

  for (const doc of documents) {
    const result = validateDocument(doc);

    if (result.valid) {
      valid.push(doc);
    } else {
      invalid.push(doc);
      logger.error(`Invalid document ${doc.doc_id}: ${result.errors.join(', ')}`);
    }

    // Log warnings
    if (result.warnings.length > 0) {
      logger.warn(`Document ${doc.doc_id} warnings: ${result.warnings.join(', ')}`);
    }
  }

  if (invalid.length > 0) {
    logger.error(`Validation failed for ${invalid.length}/${documents.length} documents in ${hourBucket}`);
  }

  return { valid, invalid };
}

// ------------------------------------------------------------
// INPUT VALIDATION
// ------------------------------------------------------------

/**
 * Validate hour bucket format
 */
export function validateHourBucket(hourBucket: string): void {
  if (!hourBucket || hourBucket.trim() === '') {
    throw new ValidationError('Hour bucket is required', { hourBucket });
  }

  // Check format: YYYY-MM-DDTHH:00:00Z
  const regex = /^\d{4}-\d{2}-\d{2}T\d{2}:00:00Z$/;
  if (!regex.test(hourBucket)) {
    throw new ValidationError(
      'Hour bucket must be in format YYYY-MM-DDTHH:00:00Z',
      { hourBucket }
    );
  }

  // Check if valid date
  const date = new Date(hourBucket);
  if (isNaN(date.getTime())) {
    throw new ValidationError('Hour bucket is not a valid date', { hourBucket });
  }

  // Check if not in future
  const now = new Date();
  if (date > now) {
    throw new ValidationError('Hour bucket cannot be in the future', { hourBucket, now: now.toISOString() });
  }
}

/**
 * Validate backfill range
 */
export function validateBackfillRange(start: Date, end: Date): void {
  if (start >= end) {
    throw new ValidationError('Backfill start must be before end', {
      start: start.toISOString(),
      end: end.toISOString(),
    });
  }

  const now = new Date();
  if (end > now) {
    throw new ValidationError('Backfill end cannot be in the future', {
      end: end.toISOString(),
      now: now.toISOString(),
    });
  }

  // Warn if range is very large
  const hours = (end.getTime() - start.getTime()) / (1000 * 60 * 60);
  if (hours > 720) {  // 30 days
    logger.warn(`Large backfill range: ${hours} hours (${Math.round(hours / 24)} days)`);
  }
}
