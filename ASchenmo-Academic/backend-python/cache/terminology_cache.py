"""
Terminology Cache - LanceDB-based caching for Wikidata/Wikipedia queries
"""

import os
import time
import hashlib
from typing import List, Dict, Optional
from pathlib import Path

try:
    import lancedb
    import pyarrow as pa
    LANCEDB_AVAILABLE = True
except ImportError:
    LANCEDB_AVAILABLE = False
    print("Warning: lancedb not installed. Terminology caching disabled.")


class TerminologyCache:
    """
    LanceDB-based cache for terminology queries
    
    Features:
    - 30-day TTL (terminology data is relatively stable)
    - Semantic similarity matching for fuzzy queries
    - Separate tables for search/translate/definition
    """
    
    def __init__(self, cache_dir: str = "./cache/terminology_db", ttl_days: int = 30):
        """
        Initialize terminology cache
        
        Args:
            cache_dir: Directory for LanceDB storage
            ttl_days: Time-to-live in days (default 30 days)
        """
        if not LANCEDB_AVAILABLE:
            self.enabled = False
            return
        
        self.cache_dir = Path(cache_dir)
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        
        self.ttl_seconds = ttl_days * 24 * 3600
        self.enabled = True
        
        # Connect to LanceDB
        self.db = lancedb.connect(str(self.cache_dir))
        
        # Initialize tables
        self._init_tables()
        
        # Statistics
        self.stats = {
            "search_hits": 0,
            "search_misses": 0,
            "translate_hits": 0,
            "translate_misses": 0,
            "definition_hits": 0,
            "definition_misses": 0,
        }
    
    def _init_tables(self):
        """Initialize cache tables if they don't exist"""
        
        # Search cache schema
        search_schema = pa.schema([
            pa.field("query_hash", pa.string()),
            pa.field("query", pa.string()),
            pa.field("language", pa.string()),
            pa.field("results_json", pa.string()),
            pa.field("timestamp", pa.float64()),
        ])
        
        # Translation cache schema
        translate_schema = pa.schema([
            pa.field("term_hash", pa.string()),
            pa.field("term", pa.string()),
            pa.field("source_lang", pa.string()),
            pa.field("target_lang", pa.string()),
            pa.field("result_json", pa.string()),
            pa.field("timestamp", pa.float64()),
        ])
        
        # Definition cache schema
        definition_schema = pa.schema([
            pa.field("term_hash", pa.string()),
            pa.field("term", pa.string()),
            pa.field("language", pa.string()),
            pa.field("result_json", pa.string()),
            pa.field("timestamp", pa.float64()),
        ])
        
        # Create tables if they don't exist
        if "terminology_search" not in self.db.table_names():
            self.db.create_table("terminology_search", schema=search_schema)
        
        if "terminology_translate" not in self.db.table_names():
            self.db.create_table("terminology_translate", schema=translate_schema)
        
        if "terminology_definition" not in self.db.table_names():
            self.db.create_table("terminology_definition", schema=definition_schema)
    
    def _make_hash(self, *args) -> str:
        """Create hash from arguments"""
        content = "|".join(str(arg) for arg in args)
        return hashlib.md5(content.encode()).hexdigest()
    
    def _is_expired(self, timestamp: float) -> bool:
        """Check if cache entry is expired"""
        return (time.time() - timestamp) > self.ttl_seconds
    
    def get_search(self, query: str, language: str) -> Optional[List[Dict]]:
        """Get cached search results"""
        if not self.enabled:
            return None
        
        query_hash = self._make_hash(query, language)
        
        try:
            table = self.db.open_table("terminology_search")
            results = table.search().where(f"query_hash = '{query_hash}'").limit(1).to_list()
            
            if results:
                entry = results[0]
                if not self._is_expired(entry["timestamp"]):
                    self.stats["search_hits"] += 1
                    import json
                    return json.loads(entry["results_json"])
        except Exception as e:
            print(f"Cache read error: {e}")
        
        self.stats["search_misses"] += 1
        return None
    
    def set_search(self, query: str, language: str, results: List[Dict]):
        """Cache search results"""
        if not self.enabled:
            return
        
        query_hash = self._make_hash(query, language)
        
        try:
            import json
            table = self.db.open_table("terminology_search")
            
            # Delete old entry if exists
            try:
                table.delete(f"query_hash = '{query_hash}'")
            except:
                pass
            
            # Insert new entry
            data = [{
                "query_hash": query_hash,
                "query": query,
                "language": language,
                "results_json": json.dumps(results, ensure_ascii=False),
                "timestamp": time.time(),
            }]
            table.add(data)
        except Exception as e:
            print(f"Cache write error: {e}")
    
    def get_translation(self, term: str, source_lang: str, target_lang: str) -> Optional[Dict]:
        """Get cached translation"""
        if not self.enabled:
            return None
        
        term_hash = self._make_hash(term, source_lang, target_lang)
        
        try:
            table = self.db.open_table("terminology_translate")
            results = table.search().where(f"term_hash = '{term_hash}'").limit(1).to_list()
            
            if results:
                entry = results[0]
                if not self._is_expired(entry["timestamp"]):
                    self.stats["translate_hits"] += 1
                    import json
                    return json.loads(entry["result_json"])
        except Exception as e:
            print(f"Cache read error: {e}")
        
        self.stats["translate_misses"] += 1
        return None
    
    def set_translation(self, term: str, source_lang: str, target_lang: str, result: Dict):
        """Cache translation result"""
        if not self.enabled:
            return
        
        term_hash = self._make_hash(term, source_lang, target_lang)
        
        try:
            import json
            table = self.db.open_table("terminology_translate")
            
            # Delete old entry if exists
            try:
                table.delete(f"term_hash = '{term_hash}'")
            except:
                pass
            
            # Insert new entry
            data = [{
                "term_hash": term_hash,
                "term": term,
                "source_lang": source_lang,
                "target_lang": target_lang,
                "result_json": json.dumps(result, ensure_ascii=False),
                "timestamp": time.time(),
            }]
            table.add(data)
        except Exception as e:
            print(f"Cache write error: {e}")
    
    def get_definition(self, term: str, language: str) -> Optional[Dict]:
        """Get cached definition"""
        if not self.enabled:
            return None
        
        term_hash = self._make_hash(term, language)
        
        try:
            table = self.db.open_table("terminology_definition")
            results = table.search().where(f"term_hash = '{term_hash}'").limit(1).to_list()
            
            if results:
                entry = results[0]
                if not self._is_expired(entry["timestamp"]):
                    self.stats["definition_hits"] += 1
                    import json
                    return json.loads(entry["result_json"])
        except Exception as e:
            print(f"Cache read error: {e}")
        
        self.stats["definition_misses"] += 1
        return None
    
    def set_definition(self, term: str, language: str, result: Dict):
        """Cache definition result"""
        if not self.enabled:
            return
        
        term_hash = self._make_hash(term, language)
        
        try:
            import json
            table = self.db.open_table("terminology_definition")
            
            # Delete old entry if exists
            try:
                table.delete(f"term_hash = '{term_hash}'")
            except:
                pass
            
            # Insert new entry
            data = [{
                "term_hash": term_hash,
                "term": term,
                "language": language,
                "result_json": json.dumps(result, ensure_ascii=False),
                "timestamp": time.time(),
            }]
            table.add(data)
        except Exception as e:
            print(f"Cache write error: {e}")
    
    def get_stats(self) -> Dict:
        """Get cache statistics"""
        total_hits = (
            self.stats["search_hits"] +
            self.stats["translate_hits"] +
            self.stats["definition_hits"]
        )
        total_misses = (
            self.stats["search_misses"] +
            self.stats["translate_misses"] +
            self.stats["definition_misses"]
        )
        total_requests = total_hits + total_misses
        
        hit_rate = (total_hits / total_requests * 100) if total_requests > 0 else 0
        
        return {
            **self.stats,
            "total_hits": total_hits,
            "total_misses": total_misses,
            "total_requests": total_requests,
            "hit_rate": f"{hit_rate:.1f}%",
        }
    
    def clear_expired(self):
        """Clear expired cache entries"""
        if not self.enabled:
            return
        
        current_time = time.time()
        cutoff_time = current_time - self.ttl_seconds
        
        try:
            for table_name in ["terminology_search", "terminology_translate", "terminology_definition"]:
                table = self.db.open_table(table_name)
                table.delete(f"timestamp < {cutoff_time}")
            print(f"Cleared expired entries (older than {self.ttl_seconds / 86400:.1f} days)")
        except Exception as e:
            print(f"Error clearing expired entries: {e}")


# Global cache instance
_cache_instance = None


def get_cache() -> TerminologyCache:
    """Get global cache instance"""
    global _cache_instance
    if _cache_instance is None:
        _cache_instance = TerminologyCache()
    return _cache_instance


if __name__ == "__main__":
    # Test cache
    cache = TerminologyCache(ttl_days=30)
    
    # Test search cache
    print("Testing search cache...")
    test_results = [{"qid": "Q11660", "label": "人工智能"}]
    cache.set_search("人工智能", "zh", test_results)
    cached = cache.get_search("人工智能", "zh")
    print(f"Cached search result: {cached}")
    
    # Test translation cache
    print("\nTesting translation cache...")
    test_translation = {"source": "人工智能", "target": "artificial intelligence", "qid": "Q11660"}
    cache.set_translation("人工智能", "zh", "en", test_translation)
    cached = cache.get_translation("人工智能", "zh", "en")
    print(f"Cached translation: {cached}")
    
    # Print stats
    print("\nCache statistics:")
    print(cache.get_stats())
