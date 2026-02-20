#!/bin/bash
#
# Build Lambda deployment package
#
# Usage:
#   ./scripts/build-lambda-full.sh
#
# Output:
#   lambda.zip - Ready for Lambda deployment
#

set -e

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUILD_DIR="$PROJECT_ROOT/dist"
ZIP_FILE="$PROJECT_ROOT/lambda.zip"

echo ""
echo "╔════════════════════════════════════════════════════════════╗"
echo "║           BUILDING LAMBDA PACKAGE                          ║"
echo "╚════════════════════════════════════════════════════════════╝"
echo ""

# Clean
echo "→ Cleaning previous builds..."
rm -rf "$BUILD_DIR" "$ZIP_FILE" 2>/dev/null || true
mkdir -p "$BUILD_DIR"

# Compile
echo "→ Compiling TypeScript..."
cd "$PROJECT_ROOT"
npx tsc

# Create .env
echo "→ Creating .env config..."
cat > "$BUILD_DIR/.env" << 'EOF'
OPENSEARCH_HOST=vpc-obs-dev-rub4kd7dm65qft74723t7f4nlq.us-east-1.es.amazonaws.com
OPENSEARCH_PORT=443
OPENSEARCH_USE_SSL=true
OPENSEARCH_USE_AWS_AUTH=true
AWS_REGION=us-east-1
RAW_LOGS_INDEX_PATTERN=obs-logs-dev
HOURLY_ROLLUP_INDEX=skyrelis-hourly-test
LOG_LEVEL=info
STREAM_MODE=true
EOF

# Install dependencies
echo "→ Installing dependencies..."
cp "$PROJECT_ROOT/package.json" "$BUILD_DIR/"
cd "$BUILD_DIR"
npm install --production --ignore-scripts --silent 2>/dev/null

# Optimize
echo "→ Optimizing package size..."
rm -rf node_modules/aws-sdk 2>/dev/null || true
find node_modules -name "*.d.ts" -delete 2>/dev/null || true
find node_modules -name "*.map" -delete 2>/dev/null || true
find node_modules -name "*.md" -delete 2>/dev/null || true
find node_modules -name "LICENSE*" -delete 2>/dev/null || true
rm -rf node_modules/**/test node_modules/**/tests 2>/dev/null || true

# Create Lambda entry point
echo "→ Creating Lambda entry point..."
cat > "$BUILD_DIR/lambda.js" << 'EOF'
// Lambda entry point - re-exports handler from compiled code
const { handler } = require('./handlers/lambda');
module.exports = { handler };
EOF

# Zip
echo "→ Creating zip file..."
rm -f package.json package-lock.json
zip -rq "$ZIP_FILE" . -x "*.map"

cd "$PROJECT_ROOT"

# Get size
SIZE=$(du -h "$ZIP_FILE" | cut -f1)

echo ""
echo "╔════════════════════════════════════════════════════════════╗"
echo "║                    BUILD COMPLETE                          ║"
echo "╠════════════════════════════════════════════════════════════╣"
echo "║                                                            ║"
echo "║  Output: lambda.zip                                        ║"
echo "║  Size:   $SIZE                                              ║"
echo "║                                                            ║"
echo "║  Lambda Settings:                                          ║"
echo "║    Handler:  lambda.handler                                ║"
echo "║    Runtime:  nodejs18.x or nodejs20.x                      ║"
echo "║    Timeout:  300 seconds                                   ║"
echo "║    Memory:   512 MB                                        ║"
echo "║                                                            ║"
echo "║  Invoke with:                                              ║"
echo "║    {}                    → Previous hour                   ║"
echo "║    {\"backfill\": \"7d\"}   → Last 7 days                     ║"
echo "║    {\"backfill\": \"24h\"}  → Last 24 hours                   ║"
echo "║                                                            ║"
echo "╚════════════════════════════════════════════════════════════╝"
echo ""
