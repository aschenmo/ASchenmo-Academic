#!/usr/bin/env bash
# setup.sh — One-click Python backend initialization
# Usage:  cd backend-python && bash setup.sh
#
# Creates .venv, installs dependencies, verifies core imports.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "🔧 ASchenmo Academic — Python Backend Setup"
echo "============================================"

# 1) Create venv
if [ ! -d ".venv" ]; then
    echo "▸ Creating virtual environment..."
    python3 -m venv .venv
    echo "  ✅ .venv created"
else
    echo "  ℹ️  .venv already exists, skipping creation"
fi

# 2) Upgrade pip
echo "▸ Upgrading pip..."
.venv/bin/pip install --upgrade pip --quiet

# 3) Install core dependencies (must-have for startup)
echo "▸ Installing core dependencies (uvicorn, fastapi, litellm)..."
.venv/bin/pip install --quiet uvicorn fastapi pydantic litellm backoff httpx

# 4) Install orchestrator deps
echo "▸ Installing orchestrator dependencies (langgraph, langchain-core)..."
.venv/bin/pip install --quiet langgraph langchain-core tavily-python

# 5) Install document processing deps
echo "▸ Installing document processing dependencies..."
.venv/bin/pip install --quiet pypdf python-docx python-pptx openpyxl markitdown kreuzberg

# 6) Install scientific computing deps
echo "▸ Installing scientific computing dependencies..."
.venv/bin/pip install --quiet plotly kaleido sympy RestrictedPython pandas matplotlib scipy

# 7) Install vector DB
echo "▸ Installing vector database (lancedb)..."
.venv/bin/pip install --quiet lancedb

# 8) Try to install sentence-transformers (may fail due to torch size)
echo "▸ Attempting to install sentence-transformers (optional, requires torch ~900MB)..."
.venv/bin/pip install --quiet sentence-transformers 2>/dev/null || {
    echo "  ⚠️  sentence-transformers installation failed (likely disk space for torch)"
    echo "     This is optional — vector embedding will fall back to API-based approach"
}

# 9) Verify
echo ""
echo "▸ Verifying core imports..."
.venv/bin/python -c "
import uvicorn, fastapi, litellm, pypdf, kreuzberg, lancedb
from main import app
print('  ✅ All core modules import successfully')
print('  ✅ FastAPI app loads OK')
"

echo ""
echo "============================================"
echo "✅ Setup complete!"
echo ""
echo "To start the backend:"
echo "  cd $(pwd)"
echo "  .venv/bin/python main.py"
echo ""
echo "Or let the Tauri app auto-start it."
