#!/bin/bash
#
# Build Lambda deployment package
#
# Usage:
#   ./scripts/build-lambda.sh
#
# Output:
#   lambda.zip - Ready for Lambda deployment (in project root)
#

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
BUILD_DIR="$PROJECT_ROOT/dist"
LAMBDA_DIR="$PROJECT_ROOT/lambda-package"
ZIP_FILE="$PROJECT_ROOT/lambda.zip"

echo "=========================================="
echo "Building Lambda Deployment Package"
echo "=========================================="

# Clean previous builds
echo "Cleaning previous builds..."
rm -rf "$LAMBDA_DIR"
rm -f "$ZIP_FILE"

# Compile TypeScript
echo "Compiling TypeScript..."
cd "$PROJECT_ROOT"
npm run build

# Create lambda package directory
echo "Creating package directory..."
mkdir -p "$LAMBDA_DIR"

# Copy compiled JavaScript (entire dist directory structure)
echo "Copying compiled files..."
cp -r "$BUILD_DIR"/* "$LAMBDA_DIR/"

# Install production dependencies
echo "Installing production dependencies..."
cd "$LAMBDA_DIR"
cp "$PROJECT_ROOT/package.json" .
cp "$PROJECT_ROOT/package-lock.json" . 2>/dev/null || true

# Install only production dependencies
npm install --production --ignore-scripts

# Remove unnecessary files to reduce package size
echo "Optimizing package size..."
rm -rf node_modules/aws-sdk  # AWS SDK is provided by Lambda runtime
rm -rf node_modules/**/*.md
rm -rf node_modules/**/*.ts
rm -rf node_modules/**/*.map
rm -rf node_modules/**/test
rm -rf node_modules/**/tests
rm -rf node_modules/**/.github
rm -rf node_modules/**/docs
rm -rf node_modules/**/example
rm -rf node_modules/**/examples
find node_modules -name "*.d.ts" -delete 2>/dev/null || true
find node_modules -name "LICENSE*" -delete 2>/dev/null || true
find node_modules -name "CHANGELOG*" -delete 2>/dev/null || true
find node_modules -name "README*" -delete 2>/dev/null || true

# Remove package.json and lock file from lambda package
rm -f package.json package-lock.json

# Create zip file
echo "Creating zip file..."
cd "$LAMBDA_DIR"
zip -r "$ZIP_FILE" . -x "*.git*"

# Show package info
echo ""
echo "=========================================="
echo "Lambda package created successfully!"
echo "=========================================="
echo "Location: $ZIP_FILE"
echo "Size: $(du -h "$ZIP_FILE" | cut -f1)"
echo ""
echo "Lambda Configuration:"
echo "  Handler: handlers/lambda.handler"
echo "  Runtime: nodejs18.x (or nodejs20.x)"
echo "  Timeout: 300 seconds (recommended)"
echo "  Memory: 512 MB (minimum recommended)"
echo ""
echo "Environment Variables Required:"
echo "  OPENSEARCH_HOST"
echo "  OPENSEARCH_PORT"
echo "  OPENSEARCH_USE_SSL"
echo "  OPENSEARCH_USE_AWS_AUTH=true"
echo "  AWS_REGION"
echo "=========================================="

# Cleanup
cd "$PROJECT_ROOT"
rm -rf "$LAMBDA_DIR"

echo "Done!"
