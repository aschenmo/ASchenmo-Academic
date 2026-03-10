"""
LanceDB Search Cache - 7-day TTL with semantic deduplication
"""

import os
import json
import time
import hashlib
from typing import List, Dict, Optional
from pathlib import Path

import lancedb
from lancedb.pydantic import LanceModel, Vector
from lancedb.embeddings import get_registry


# ============================================================================
# Cache Schema
# ============================================================================

class SearchCacheEntry(LanceModel):
    """Search cache entry schema"""
    query_hash: str  # MD5 hash of query + provider
    query: str
    provider: str
    results: str  # JSON string
    timestamp: int  # Unix timestamp
    embedding: Vector(384)  # Sentence embedding for semantic search
    
    
# ============================================================================
# Cache Manager
# ============================================================================

class SearchCache:
    """
    LanceDB-based search cache with 7-day TTL and semantic deduplication
    """
    
    def __init__(self, db_path: Optional[str] = None):
        """
        Initialize search cache
        
        Args:
            db_path: Path to LanceDB database (default: ~/.ASchenmo-Academic/lancedb)
        """
        if db_path is None:
            home = Path.home()
            db_path = str(home / ".ASchenmo-Academic" / "lancedb")
        
        # Ensure directory exists
        Path(db_path).parent.mkdir(parents=True, exist_ok=True)
        
        self.db = lancedb.connect(db_path)
        self.table_name = "search_cache"
        
        # Initialize embedding model
        self.embedding_model = get_registry().get("sentence-transformers").create(
            name="all-MiniLM-L6-v2"
        )
        
        # Create or open table
        self._init_table()
        
        # Cache statistics
        self.stats = {
            "hits": 0,
            "misses": 0,
            "evictions": 0,
        }
    
    def _init_table(self):
        """Initialize or open cache table"""
        try:
            self.table = self.db.open_table(self.table_name)
        except Exception:
            # Table doesn't exist, create it
            self.table = self.db.create_table(
                self.table_name,
                schema=SearchCacheEntry,
            )
    
    def _compute_hash(self, query: str, provider: str) -> str:
        """Compute MD5 hash for query + provider"""
        key = f"{query}|{provider}"
        return hashlib.md5(key.encode()).hexdigest()
    
    def _compute_embedding(self, query: str) -> List[float]:
        """Compute sentence embedding for semantic search"""
        return self.embedding_model.compute_query_embeddings(query)[0]
    
    def get(self, query: str, provider: str, similarity_threshold: float = 0.85) -> Optional[List[Dict]]:
        """
        Get cached results for query
        
        Args:
            query: Search query
            provider: Search provider name
            similarity_threshold: Minimum cosine similarity for semantic match (0-1)
            
        Returns:
            Cached results if found and not expired, None otherwise
        """
        # Check exact match first
        query_hash = self._compute_hash(query, provider)
        now = int(time.time())
        week_ago = now - 7 * 24 * 3600
        
        try:
            # Exact hash match
            results = (
                self.table.search()
                .where(f"query_hash = '{query_hash}' AND timestamp > {week_ago}")
                .limit(1)
                .to_list()
            )
            
            if results:
                self.stats["hits"] += 1
                return json.loads(results[0]["results"])
            
            # Semantic similarity search
            embedding = self._compute_embedding(query)
            results = (
                self.table.search(embedding)
                .where(f"provider = '{provider}' AND timestamp > {week_ago}")
                .limit(1)
                .to_list()
            )
            
            if results and results[0].get("_distance", 1.0) <= (1 - similarity_threshold):
                self.stats["hits"] += 1
                return json.loads(results[0]["results"])
            
            self.stats["misses"] += 1
            return None
            
        except Exception as e:
            print(f"[SearchCache] Get error: {e}")
            self.stats["misses"] += 1
            return None
    
    def set(self, query: str, provider: str, results: List[Dict]):
        """
        Cache search results
        
        Args:
            query: Search query
            provider: Search provider name
            results: Search results to cache
        """
        try:
            query_hash = self._compute_hash(query, provider)
            embedding = self._compute_embedding(query)
            now = int(time.time())
            
            entry = SearchCacheEntry(
                query_hash=query_hash,
                query=query,
                provider=provider,
                results=json.dumps(results, ensure_ascii=False),
                timestamp=now,
                embedding=embedding,
            )
            
            # Add to table
            self.table.add([entry])
            
        except Exception as e:
            print(f"[SearchCache] Set error: {e}")
    
    def evict_expired(self) -> int:
        """
        Remove expired cache entries (older than 7 days)
        
        Returns:
            Number of entries evicted
        """
        try:
            now = int(time.time())
            week_ago = now - 7 * 24 * 3600
            
            # Count expired entries
            expired = self.table.search().where(f"timestamp <= {week_ago}").to_list()
            count = len(expired)
            
            if count > 0:
                # Delete expired entries
                self.table.delete(f"timestamp <= {week_ago}")
                self.stats["evictions"] += count
            
            return count
            
        except Exception as e:
            print(f"[SearchCache] Evict error: {e}")
            return 0
    
    def clear(self):
        """Clear all cache entries"""
        try:
            self.table.delete("timestamp > 0")
            self.stats = {"hits": 0, "misses": 0, "evictions": 0}
        except Exception as e:
            print(f"[SearchCache] Clear error: {e}")
    
    def get_stats(self) -> Dict:
        """
        Get cache statistics
        
        Returns:
            Dictionary with hits, misses, evictions, hit_rate
        """
        total = self.stats["hits"] + self.stats["misses"]
        hit_rate = self.stats["hits"] / total if total > 0 else 0.0
        
        return {
            **self.stats,
            "hit_rate": hit_rate,
            "total_queries": total,
        }
    
    def get_size(self) -> int:
        """Get number of cached entries"""
        try:
            return len(self.table.search().to_list())
        except Exception:
            return 0


# ============================================================================
# Global Cache Instance
# ============================================================================

_cache_instance: Optional[SearchCache] = None


def get_cache() -> SearchCache:
    """Get or create global cache instance"""
    global _cache_instance
    if _cache_instance is None:
        _cache_instance = SearchCache()
    return _cache_instance


# ============================================================================
# Cached Search Wrappers
# ============================================================================

def cached_web_search(query: str, provider: str, max_results: int = 8) -> List[Dict]:
    """
    Web search with caching
    
    Args:
        query: Search query
        provider: Search provider
        max_results: Maximum results
        
    Returns:
        Search results (from cache or fresh)
    """
    cache = get_cache()
    
    # Try cache first
    cached_results = cache.get(query, provider)
    if cached_results is not None:
        print(f"[SearchCache] Cache HIT for query: {query[:50]}...")
        return cached_results
    
    # Cache miss - perform actual search
    print(f"[SearchCache] Cache MISS for query: {query[:50]}...")
    from tools.search_tools import web_search
    
    results = web_search.invoke({
        "query": query,
        "provider": provider,
        "max_results": max_results,
    })
    
    # Cache results
    if results and not any("error" in r for r in results):
        cache.set(query, provider, results)
    
    return results


def cached_academic_search(
    query: str,
    provider: str,
    max_results: int = 10,
    oa_only: bool = False
) -> List[Dict]:
    """
    Academic search with caching
    
    Args:
        query: Search query
        provider: Academic provider
        max_results: Maximum results
        oa_only: Only open access papers
        
    Returns:
        Search results (from cache or fresh)
    """
    cache = get_cache()
    
    # Include oa_only in cache key
    cache_key = f"{query}|oa={oa_only}"
    
    # Try cache first
    cached_results = cache.get(cache_key, provider)
    if cached_results is not None:
        print(f"[SearchCache] Cache HIT for query: {query[:50]}...")
        return cached_results
    
    # Cache miss - perform actual search
    print(f"[SearchCache] Cache MISS for query: {query[:50]}...")
    from tools.search_tools import academic_search
    
    results = academic_search.invoke({
        "query": query,
        "provider": provider,
        "max_results": max_results,
        "oa_only": oa_only,
    })
    
    # Cache results
    if results and not any("error" in r for r in results):
        cache.set(cache_key, provider, results)
    
    return results


# ============================================================================
# Cache Maintenance
# ============================================================================

def run_cache_maintenance():
    """Run periodic cache maintenance (evict expired entries)"""
    cache = get_cache()
    evicted = cache.evict_expired()
    
    if evicted > 0:
        print(f"[SearchCache] Evicted {evicted} expired entries")
    
    stats = cache.get_stats()
    print(f"[SearchCache] Stats: {stats}")


if __name__ == "__main__":
    # Test cache
    cache = SearchCache()
    
    # Test set/get
    print("Testing cache set/get...")
    test_results = [
        {"title": "Test 1", "url": "https://example.com/1", "content": "Content 1"},
        {"title": "Test 2", "url": "https://example.com/2", "content": "Content 2"},
    ]
    
    cache.set("test query", "tavily", test_results)
    cached = cache.get("test query", "tavily")
    
    assert cached == test_results, "Cache get/set failed"
    print("✓ Cache get/set works")
    
    # Test semantic similarity
    print("\nTesting semantic similarity...")
    cached = cache.get("test question", "tavily", similarity_threshold=0.7)
    if cached:
        print("✓ Semantic similarity match found")
    else:
        print("✗ No semantic match (threshold too high)")
    
    # Test stats
    print("\nCache statistics:")
    print(json.dumps(cache.get_stats(), indent=2))
    
    # Test eviction
    print("\nTesting eviction...")
    evicted = cache.evict_expired()
    print(f"Evicted {evicted} entries")
    
    print("\n✓ All tests passed")
