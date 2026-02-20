# Skyrelis Hourly Compute

Hourly rollup system for OpenSearch LLM/AI agent observability logs.

## Overview

This system aggregates raw logs from `obs-logs-*` index pattern into hourly rollup documents in `obs-rollup-hourly`. Designed to handle up to **1 million logs per hour** using memory-safe composite aggregations.

### Key Features

- **Composite Aggregation**: Uses OpenSearch composite aggregation for memory-safe pagination
- **Multi-tenant**: Groups by organization, application, and agent
- **Idempotent**: Safe to re-run (uses deterministic document IDs)
- **Scalable**: Handles 1M+ logs/hour without loading raw documents into memory
- **Comprehensive Metrics**: Captures counts, latency, tokens, volume, RAG metrics, and breakdowns

## Architecture

```
┌─────────────────┐     ┌──────────────────────┐     ┌─────────────────────┐
│   obs-logs-*    │────▶│  Hourly Rollup Job   │────▶│  obs-rollup-hourly  │
│  (raw logs)     │     │  (composite agg)     │     │  (rollup docs)      │
└─────────────────┘     └──────────────────────┘     └─────────────────────┘
                                  │
                                  ▼
                        ┌──────────────────────┐
                        │  Future: Daily/Weekly │
                        │  Rollups, Dashboards  │
                        └──────────────────────┘
```

## Installation

```bash
npm install
```

## Configuration

Copy `.env.example` to `.env` and configure:

```bash
cp .env.example .env
```

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `OPENSEARCH_HOST` | OpenSearch host | `localhost` |
| `OPENSEARCH_PORT` | OpenSearch port | `9200` |
| `OPENSEARCH_USERNAME` | Basic auth username | `admin` |
| `OPENSEARCH_PASSWORD` | Basic auth password | `admin` |
| `OPENSEARCH_USE_SSL` | Enable SSL | `true` |
| `OPENSEARCH_USE_AWS_AUTH` | Use AWS IAM auth | `false` |
| `AWS_REGION` | AWS region for IAM auth | `us-east-1` |
| `RAW_LOGS_INDEX_PATTERN` | Source index pattern | `obs-logs-*` |
| `HOURLY_ROLLUP_INDEX` | Target rollup index | `obs-rollup-hourly` |
| `COMPOSITE_PAGE_SIZE` | Aggregation page size | `5000` |
| `LOG_LEVEL` | Logging level | `info` |

## Usage

### Build

```bash
npm run build
```

### Run Hourly Rollup (Previous Hour)

```bash
# Development
npm run rollup

# Production
node dist/cli.js rollup
```

### Run Rollup for Specific Hour

```bash
npm run dev -- rollup --hour 2026-02-10T17:00:00Z
```

### Backfill Historical Data

```bash
npm run dev -- backfill --start 2026-02-01T00:00:00Z --end 2026-02-10T00:00:00Z
```

### Health Check

```bash
npm run dev -- health
```

### View Configuration

```bash
npm run dev -- config
```

### Generate Sample Query

```bash
npm run dev -- query
```

## Cron Setup

Add to crontab for hourly execution:

```bash
# Run rollup every hour at minute 5 (to ensure previous hour's logs are ingested)
5 * * * * cd /path/to/skyrelis-hourly-compute && node dist/cli.js rollup >> /var/log/rollup.log 2>&1
```

## Rollup Document Schema

Each rollup document contains:

```typescript
{
  // Identifiers
  docId: string;           // Unique ID for idempotent upserts
  id: string;              // Composite ID: {org}_{app}_{agent}
  hourBucket: string;      // ISO hour: 2026-02-10T17:00:00Z

  // Dimensions
  orgId: string;
  orgName: string;
  applicationId: string;
  applicationName: string;
  agentName: string;

  // Counts
  requestCount: number;
  errorCount: number;      // HTTP status >= 400
  sessionCount: number;    // Unique sessions
  conversationCount: number;

  // Volume
  totalBytesIn: number;
  totalBytesOut: number;
  totalInputTokens: number;
  totalOutputTokens: number;

  // Performance
  totalLatencyMs: number;
  totalModelLatencyMs: number;
  totalDurationSeconds: number;
  minLatencyMs: number;
  maxLatencyMs: number;

  // RAG
  totalRagChunks: number;
  ragRequestCount: number;

  // Breakdowns
  routes: { [route: string]: RouteMetrics };
  models: { [model: string]: ModelMetrics };
  modelProviders: { [provider: string]: number };
  retrievalModes: { [mode: string]: RetrievalModeMetrics };
  httpStatusCodes: { [code: string]: number };
}
```

## Programmatic Usage

```typescript
import { runHourlyRollup, runBackfill, getOpenSearchClient } from 'skyrelis-hourly-compute';

// Run rollup for previous hour
const result = await runHourlyRollup();
console.log(`Created ${result.documentsCreated} documents`);

// Run rollup for specific hour
const result = await runHourlyRollup({
  hourBucket: '2026-02-10T17:00:00Z'
});

// Backfill date range
const results = await runBackfill({
  startHour: '2026-02-01T00:00:00Z',
  endHour: '2026-02-10T00:00:00Z'
});

// Direct client access
const client = getOpenSearchClient();
const healthy = await client.healthCheck();
```

## Query Examples

### Query Rollup Index for Dashboard

```json
// Top applications by request count (last 24h)
GET obs-rollup-hourly/_search
{
  "size": 0,
  "query": {
    "range": {
      "hour_bucket": {
        "gte": "now-24h/h",
        "lt": "now/h"
      }
    }
  },
  "aggs": {
    "by_application": {
      "terms": {
        "field": "application_name",
        "size": 10,
        "order": { "total_requests": "desc" }
      },
      "aggs": {
        "total_requests": { "sum": { "field": "request_count" } },
        "total_errors": { "sum": { "field": "error_count" } },
        "total_latency": { "sum": { "field": "total_latency_ms" } }
      }
    }
  }
}
```

### 7-Day Rollup per Organization

```json
GET obs-rollup-hourly/_search
{
  "size": 0,
  "query": {
    "range": {
      "hour_bucket": {
        "gte": "now-7d/d",
        "lt": "now/d"
      }
    }
  },
  "aggs": {
    "by_org": {
      "terms": { "field": "org_id", "size": 100 },
      "aggs": {
        "total_requests": { "sum": { "field": "request_count" } },
        "total_tokens": { "sum": { "field": "total_tokens" } },
        "avg_latency": {
          "bucket_script": {
            "buckets_path": {
              "total_latency": "total_latency.value",
              "total_requests": "total_requests.value"
            },
            "script": "params.total_requests > 0 ? params.total_latency / params.total_requests : 0"
          }
        },
        "total_latency": { "sum": { "field": "total_latency_ms" } }
      }
    }
  }
}
```

## Project Structure

```
src/
├── index.ts              # Main exports
├── cli.ts                # CLI entry point
├── config.ts             # Configuration management
├── schema.ts             # Discovered field schema
├── types.ts              # TypeScript type definitions
├── logger.ts             # Winston logger setup
├── opensearch-client.ts  # OpenSearch client wrapper
├── aggregation-builder.ts # Composite aggregation builder
├── transformer.ts        # Bucket to document transformer
└── rollup-executor.ts    # Main rollup orchestrator
```

## Schema Discovery

The schema was discovered from the `obs-logs-dev` index mapping. Key field types:

| Field | Type | Notes |
|-------|------|-------|
| `log.attributes.latency_ms` | long | Direct aggregation |
| `log.attributes.bytes_in` | long | Direct aggregation |
| `log.attributes.http_status_code` | integer | Direct aggregation |
| `log.attributes.ai_rag_retrieved_count` | keyword | **Needs script conversion** |
| `log.attributes.timestamp` | date | Time filtering |

## Future Enhancements

- [ ] Daily rollups from hourly data
- [ ] Weekly rollups from daily data
- [ ] RAG document-level analytics
- [ ] Cost attribution per organization
- [ ] Anomaly detection integration
- [ ] Grafana dashboard templates

## License

MIT
