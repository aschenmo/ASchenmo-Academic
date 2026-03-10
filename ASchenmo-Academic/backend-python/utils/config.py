import sqlite3
import json
import os
from pathlib import Path
from typing import Any, Dict, Optional
import logging

logger = logging.getLogger(__name__)

class AppConfig:
    def __init__(self, db_path: Optional[str] = None):
        if db_path is None:
            home = Path.home()
            db_path = str(home / ".ASchenmo-Academic" / "database.sqlite")
        self.db_path = db_path
        self._settings: Dict[str, Any] = {}
        self.load_settings()

    def load_settings(self):
        """Load settings from SQLite app_settings table."""
        if not os.path.exists(self.db_path):
            logger.warning(f"Database not found at {self.db_path}")
            return

        try:
            conn = sqlite3.connect(self.db_path)
            cursor = conn.cursor()
            # The key 'settings' stores the entire state from useSettingsStore
            cursor.execute("SELECT value FROM app_settings WHERE key = 'settings'")
            row = cursor.fetchone()
            if row:
                self._settings = json.loads(row[0])
                logger.info("Settings loaded successfully from SQLite")
            conn.close()
        except Exception as e:
            logger.error(f"Failed to load settings from SQLite: {e}")

    def get(self, key: str, default: Any = None) -> Any:
        return self._settings.get(key, default)

    def get_doc_service(self, service_id: str) -> Optional[Dict[str, Any]]:
        """Get specific document service configuration."""
        services = self._settings.get("docServices", [])
        for s in services:
            if s.get("id") == service_id:
                return s
        return None

    def get_default_ocr_service(self) -> Optional[Dict[str, Any]]:
        services = self._settings.get("docServices", [])
        # Find the one marked as default for OCR
        for s in services:
            if s.get("type") == "ocr" and s.get("isDefault"):
                return s
        # Fallback to first ocr service if none marked as default
        ocr_services = [s for s in services if s.get("type") == "ocr"]
        return ocr_services[0] if ocr_services else None

    def get_default_pdf_service(self) -> Optional[Dict[str, Any]]:
        services = self._settings.get("docServices", [])
        for s in services:
            if s.get("type") == "pdf" and s.get("isDefault"):
                return s
        pdf_services = [s for s in services if s.get("type") == "pdf"]
        return pdf_services[0] if pdf_services else None

_config: Optional[AppConfig] = None

def get_config() -> AppConfig:
    global _config
    if _config is None:
        _config = AppConfig()
    return _config
