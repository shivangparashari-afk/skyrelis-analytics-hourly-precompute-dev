/**
 * ============================================================
 * IDENTITY METRICS
 * ============================================================
 * 
 * Functions for extracting identity/name fields.
 * These are used for display purposes.
 */

import { FIELDS } from '../../config/fields';

/**
 * ORG NAME
 * 
 * Get the organization name for display.
 */
export function getOrgNameAggregation(): Record<string, unknown> {
  return {
    terms: { field: FIELDS.orgName, size: 1 },
  };
}

export function extractOrgName(bucket: Record<string, unknown>, fallback: string): string {
  return extractFirstTerm(bucket, 'org_name') || fallback;
}

/**
 * APPLICATION NAME
 * 
 * Get the application name for display.
 */
export function getApplicationNameAggregation(): Record<string, unknown> {
  return {
    terms: { field: FIELDS.applicationName, size: 1 },
  };
}

export function extractApplicationName(bucket: Record<string, unknown>, fallback: string): string {
  return extractFirstTerm(bucket, 'application_name') || fallback;
}

/**
 * AGENT ID
 * 
 * Get the agent ID.
 */
export function getAgentIdAggregation(): Record<string, unknown> {
  return {
    terms: { field: FIELDS.agentId, size: 1 },
  };
}

export function extractAgentId(bucket: Record<string, unknown>): string {
  return extractFirstTerm(bucket, 'agent_id') || '';
}

/**
 * DEPLOYMENT ENVIRONMENT
 * 
 * Get the deployment environment (dev, staging, prod).
 */
export function getDeploymentEnvAggregation(): Record<string, unknown> {
  return {
    terms: { field: FIELDS.deploymentEnvironment, size: 1 },
  };
}

export function extractDeploymentEnv(bucket: Record<string, unknown>): string {
  return extractFirstTerm(bucket, 'deployment_env') || '';
}

// ------------------------------------------------------------
// HELPER
// ------------------------------------------------------------

function extractFirstTerm(bucket: Record<string, unknown>, key: string): string {
  const agg = bucket[key] as { buckets?: Array<{ key: unknown }> } | undefined;
  if (agg?.buckets?.[0]) {
    return String(agg.buckets[0].key || '');
  }
  return '';
}
