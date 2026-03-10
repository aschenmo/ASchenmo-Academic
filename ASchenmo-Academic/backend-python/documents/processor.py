import os
import time
import uuid
import logging
import asyncio
from pathlib import Path
from typing import List, Dict, Any, Optional

import lancedb
from lancedb.pydantic import LanceModel, Vector
from lancedb.embeddings import get_registry

from documents.cloud_clients import PaddleOCRClient, MinerUClient
from utils.config import get_config

logger = logging.getLogger(__name__)

# ============================================================================
# Schema
# ============================================================================

class KBChunk(LanceModel):
    """Knowledge Base chunk schema"""
    id: str
    doc_id: str
    content: str
    chunk_index: int
    metadata: str  # JSON string
    embedding: Vector(384)  # 384 for bge-small-en-v1.5

# ============================================================================
# Ingestion Processor
# ============================================================================

class KBProcessor:
    def __init__(self, db_path: Optional[str] = None):
        if db_path is None:
            home = Path.home()
            db_path = str(home / ".ASchenmo-Academic" / "lancedb")
        
        self.db = lancedb.connect(db_path)
        self.table_name = "knowledge_base"
        from fastembed import TextEmbedding
        self.embedding_model = TextEmbedding(model_name="BAAI/bge-small-en-v1.5")
        # Add a compatibility method for LanceDB style call if needed
        self.embedding_model.compute_query_embeddings = lambda q: list(self.embedding_model.embed([q]))
        self._init_table()

    def _init_table(self):
        try:
            self.table = self.db.open_table(self.table_name)
        except Exception:
            self.table = self.db.create_table(
                self.table_name,
                schema=KBChunk,
            )

    async def process_document(self, file_path: str, doc_id: str) -> bool:
        """Fully process a document: Extract -> Chunk -> Embed -> Store."""
        try:
            # 1. Extraction Strategy based on Config
            config = get_config()
            file_ext = Path(file_path).suffix.lower().lstrip(".")
            
            content = None
            engine_name = "local"
            
            # Determine which service to use
            if file_ext == "pdf":
                service = config.get_default_pdf_service()
            else:
                service = config.get_default_ocr_service()
                
            if service and service.get("enabled"):
                sid = service.get("id")
                api_key = service.get("apiKey")
                base_url = service.get("baseUrl")
                
                if sid == "paddleocr":
                    logger.info(f"Using PaddleOCR Cloud for {file_path}")
                    client = PaddleOCRClient(api_key, base_url)
                    content = await client.process(file_path)
                    await client.close()
                    engine_name = "paddleocr"
                elif sid == "mineru":
                    logger.info(f"Using MinerU Cloud for {file_path}")
                    client = MinerUClient(api_key, base_url)
                    content = await client.process(file_path)
                    await client.close()
                    engine_name = "mineru"

            # Fallback to local if cloud failed or not enabled
            if not content:
                from kreuzberg import extract_file
                logger.info(f"Using local extraction (Kreuzberg) for {file_path}")
                try:
                    result = await extract_file(file_path)
                    content = result.content
                except Exception as e:
                    logger.error(f"Local extraction failed: {e}")
                    return False
            
            if not content:
                logger.warning(f"No content extracted from {file_path}")
                return False

            # 2. Chunk (Simple recursive-style split)
            chunks = self._chunk_text(content, chunk_size=800, overlap=150)
            
            # 3. Embed & Store
            entries = []
            for i, chunk in enumerate(chunks):
                # Compute embedding
                embedding = self.embedding_model.compute_query_embeddings(chunk)[0]
                
                entry = KBChunk(
                    id=str(uuid.uuid4()),
                    doc_id=doc_id,
                    content=chunk,
                    chunk_index=i,
                    metadata=f'{{"engine": "{engine_name}"}}',
                    embedding=embedding
                )
                entries.append(entry)
            
            if entries:
                self.table.add(entries)
                logger.info(f"Stored {len(entries)} chunks for doc_id: {doc_id} using {engine_name}")
            
            return True
        except Exception as e:
            logger.error(f"Failed to process document {doc_id}: {e}")
            import traceback
            logger.error(traceback.format_exc())
            return False

    def _chunk_text(self, text: str, chunk_size: int, overlap: int) -> List[str]:
        chunks = []
        if not text:
            return chunks
        
        start = 0
        while start < len(text):
            end = start + chunk_size
            chunks.append(text[start:end])
            start += chunk_size - overlap
            if start >= len(text):
                break
        return chunks

    def search(self, query: str, doc_ids: List[str], limit: int = 5) -> List[Dict[str, Any]]:
        """Perform semantic search across selected documents using LanceDB."""
        try:
            # 1. Compute query embedding
            embedding = self.embedding_model.compute_query_embeddings(query)[0]
            
            # 2. Build search query
            q = self.table.search(embedding).limit(limit)
            
            # 3. Apply metadata filtering if doc_ids provided
            if doc_ids:
                ids_str = ", ".join([f"'{d}'" for d in doc_ids])
                q = q.where(f"doc_id IN ({ids_str})")
            
            # 4. Execute and convert to list of dicts
            results = q.to_list()
            return results
        except Exception as e:
            logger.error(f"Search failed for query '{query}': {e}")
            return []

# Global instance
_processor: Optional[KBProcessor] = None

def get_processor() -> KBProcessor:
    global _processor
    if _processor is None:
        _processor = KBProcessor()
    return _processor
