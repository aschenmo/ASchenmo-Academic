"""Tool for high-precision document extraction using Kreuzberg."""

import os
from typing import Any, Dict, List, Optional
import asyncio

try:
    from kreuzberg import extract_file
    HAS_KREUZBERG = True
except ImportError:
    HAS_KREUZBERG = False

async def extract_document(payload: Dict[str, Any]) -> Dict[str, Any]:
    """
    Extracts content from a document file using Kreuzberg.
    
    Payload:
    - file_path: Path to the document (PDF, Word, etc.)
    - ocr: Whether to enable OCR (default: True)
    """
    file_path = payload.get("file_path")
    if not file_path:
        return {"error": "Missing file_path parameter"}
    
    if not os.path.exists(file_path):
        return {"error": f"File not found: {file_path}"}

    if not HAS_KREUZBERG:
        return {"error": "Kreuzberg library not installed in the environment"}

    try:
        # Kreuzberg's extract_file is typically async or can be run in thread
        # Based on docs, it supports various formats
        result = await extract_file(file_path)
        
        return {
            "content": result.content,
            "metadata": result.metadata,
            "format": result.mimetype,
            "success": True
        }
    except Exception as e:
        return {"error": f"Extraction failed: {str(e)}", "success": False}

def invoke(payload: Dict[str, Any]) -> Any:
    """Synchronous entry point for the tool."""
    return asyncio.run(extract_document(payload))
