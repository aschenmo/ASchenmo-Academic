import os
import time
import json
import zipfile
import io
import asyncio
import logging
import httpx
from pathlib import Path
from typing import Optional, Dict, Any, List

logger = logging.getLogger(__name__)

class CloudOCRClient:
    """Base class for Cloud OCR/Parsing services."""
    def __init__(self, api_key: str, base_url: str):
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.client = httpx.AsyncClient(timeout=60.0)

    async def close(self):
        await self.client.aclose()

class PaddleOCRClient(CloudOCRClient):
    """
    PaddleOCR Asynchronous API Client.
    Reference: PaddleOCR 文档.md
    """
    async def process(self, file_path: str) -> Optional[str]:
        if not self.api_key:
            logger.error("PaddleOCR API Key (Token) is missing")
            return None

        # 1. Submit Job using Multipart Upload (Bypass URL restrictions)
        submit_url = f"{self.base_url}/api/v1/ocr/async" if self.base_url else "https://aistudio.baidu.com/serving/api/v1/ocr/async"
        
        try:
            with open(file_path, "rb") as f:
                files = {"file": (os.path.basename(file_path), f)}
                headers = {"Authorization": f"Token {self.api_key}"}
                # Note: PaddleOCR might need specific model parameters
                data = {"model": "PP-OCRv4"} 
                
                resp = await self.client.post(submit_url, headers=headers, files=files, data=data)
                resp.raise_for_status()
                result = resp.json()
                
                job_id = result.get("job_id")
                if not job_id:
                    logger.error(f"PaddleOCR submission failed: {result}")
                    return None
                
                logger.info(f"PaddleOCR job submitted: {job_id}")
                
                # 2. Poll for Result
                poll_url = f"{self.base_url}/api/v1/ocr/async/{job_id}" if self.base_url else f"https://aistudio.baidu.com/serving/api/v1/ocr/async/{job_id}"
                
                max_retries = 30
                for _ in range(max_retries):
                    await asyncio.sleep(2)
                    poll_resp = await self.client.get(poll_url, headers=headers)
                    poll_resp.raise_for_status()
                    poll_result = poll_resp.json()
                    
                    status = poll_result.get("status")
                    if status == "completed":
                        # PaddleOCR often returns results in a specific format
                        # We extract the markdown content if available
                        return self._extract_markdown(poll_result)
                    elif status == "failed":
                        logger.error(f"PaddleOCR job failed: {poll_result}")
                        return None
                    
                logger.warning(f"PaddleOCR job timed out: {job_id}")
                return None
                
        except Exception as e:
            logger.error(f"PaddleOCR processing error: {e}")
            return None

    def _extract_markdown(self, result: Dict[str, Any]) -> str:
        # Based on documentation, results might contain markdown or JSONL
        # Here we look for the markdown field or concatenate OCR results
        results_data = result.get("results", [])
        md_parts = []
        for item in results_data:
            if "markdown" in item:
                md_parts.append(item["markdown"])
            elif "text" in item:
                md_parts.append(item["text"])
        return "\n\n".join(md_parts)

class MinerUClient(CloudOCRClient):
    """
    MinerU (MagicPDF) API Client.
    Reference: minerU接口说明.md
    """
    async def process(self, file_path: str) -> Optional[str]:
        if not self.api_key:
            logger.error("MinerU API Key is missing")
            return None

        # 1. Create Task with Multipart Upload
        base = self.base_url or "https://mineru.net"
        create_url = f"{base}/api/v1/extract" # Adjust based on actual endpoint
        
        try:
            with open(file_path, "rb") as f:
                files = {"file": (os.path.basename(file_path), f)}
                headers = {"Authorization": f"Bearer {self.api_key}"}
                
                resp = await self.client.post(create_url, headers=headers, files=files)
                resp.raise_for_status()
                result = resp.json()
                
                batch_id = result.get("data", {}).get("batch_id")
                if not batch_id:
                    logger.error(f"MinerU task creation failed: {result}")
                    return None
                
                logger.info(f"MinerU batch created: {batch_id}")
                
                # 2. Poll for Status
                status_url = f"{base}/api/v1/extract/{batch_id}"
                
                max_retries = 60
                for _ in range(max_retries):
                    await asyncio.sleep(5)
                    status_resp = await self.client.get(status_url, headers=headers)
                    status_resp.raise_for_status()
                    status_result = status_resp.json()
                    
                    state = status_result.get("data", {}).get("state")
                    if state == "success":
                        zip_url = status_result.get("data", {}).get("full_zip_url")
                        if zip_url:
                            return await self._download_and_extract_zip(zip_url)
                    elif state == "failed":
                        logger.error(f"MinerU task failed: {status_result}")
                        return None
                        
                logger.warning(f"MinerU task timed out: {batch_id}")
                return None
                
        except Exception as e:
            logger.error(f"MinerU processing error: {e}")
            return None

    async def _download_and_extract_zip(self, zip_url: str, output_dir: Optional[str] = None) -> Optional[str]:
        try:
            logger.info(f"Downloading MinerU result zip from {zip_url}")
            resp = await self.client.get(zip_url)
            resp.raise_for_status()
            
            # Use the document's directory if output_dir is provided, else use a temp dir
            base_path = Path(output_dir) if output_dir else Path(tempfile.gettempdir()) / f"mineru_{uuid.uuid4().hex}"
            base_path.mkdir(parents=True, exist_ok=True)
            
            with zipfile.ZipFile(io.BytesIO(resp.content)) as z:
                # Extract EVERYTHING to preserve layout and images
                z.extractall(path=str(base_path))
                logger.info(f"Extracted MinerU zip to {base_path}")

                # 1. Find the main Markdown file
                md_files = [f for f in z.namelist() if f.endswith(".md")]
                if not md_files:
                    logger.warning("No .md file found in MinerU zip")
                    return None

                # Usually the largest one is the main content
                main_md_name = sorted(md_files, key=lambda x: z.getinfo(x).file_size, reverse=True)[0]
                md_path = base_path / main_md_name
                
                with open(md_path, "r", encoding="utf-8") as f:
                    content = f.read()

                # 2. Fix Image Paths in Markdown
                # MinerU usually puts images in a subfolder. 
                # We want to make these paths absolute local paths so the frontend can load them via asset://
                # Or relative to the doc's final location.
                import re
                # Pattern to match ![](images/xxx.png) or <img src="images/xxx.png">
                def fix_path(match):
                    img_rel_path = match.group(1)
                    full_img_path = (base_path / img_rel_path).resolve()
                    # Return the absolute path which the frontend will convert to asset://
                    return f"![]({full_img_path})"

                # Simple regex for Markdown images
                content = re.sub(r"!\[.*?\]\((.*?)\)", fix_path, content)
                
                return content
        except Exception as e:
            logger.error(f"Failed to process MinerU zip: {e}")
            import traceback
            logger.error(traceback.format_exc())
            return None
