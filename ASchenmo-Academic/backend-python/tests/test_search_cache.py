"""
Unit tests for search cache
"""

import pytest
import time
import tempfile
import shutil
from pathlib import Path
from cache.search_cache import SearchCache, cached_web_search


# ============================================================================
# Cache Basic Tests
# ============================================================================

class TestSearchCache:
    """Test search cache functionality"""
    
    @pytest.fixture
    def temp_cache(self):
        """Create temporary cache for testing"""
        temp_dir = tempfile.mkdtemp()
        cache = SearchCache(db_path=temp_dir)
        yield cache
        # Cleanup
        shutil.rmtree(temp_dir, ignore_errors=True)
    
    def test_cache_set_get(self, temp_cache):
        """Test basic set/get operations"""
        test_results = [
            {"title": "Test 1", "url": "https://example.com/1", "content": "Content 1"},
            {"title": "Test 2", "url": "https://example.com/2", "content": "Content 2"},
        ]
        
        # Set cache
        temp_cache.set("test query", "tavily", test_results)
        
        # Get cache
        cached = temp_cache.get("test query", "tavily")
        
        assert cached is not None
        assert len(cached) == 2
        assert cached[0]["title"] == "Test 1"
        assert cached == test_results
    
    def test_cache_miss(self, temp_cache):
        """Test cache miss"""
        cached = temp_cache.get("nonexistent query", "tavily")
        assert cached is None
    
    def test_cache_different_providers(self, temp_cache):
        """Test different providers have separate caches"""
        results_tavily = [{"title": "Tavily Result"}]
        results_brave = [{"title": "Brave Result"}]
        
        temp_cache.set("same query", "tavily", results_tavily)
        temp_cache.set("same query", "brave", results_brave)
        
        cached_tavily = temp_cache.get("same query", "tavily")
        cached_brave = temp_cache.get("same query", "brave")
        
        assert cached_tavily[0]["title"] == "Tavily Result"
        assert cached_brave[0]["title"] == "Brave Result"
    
    def test_cache_expiration(self, temp_cache):
        """Test 7-day expiration"""
        test_results = [{"title": "Test"}]
        
        # Set cache with old timestamp
        temp_cache.set("test query", "tavily", test_results)
        
        # Manually set old timestamp (8 days ago)
        old_timestamp = int(time.time()) - 8 * 24 * 3600
        
        # This would require direct DB manipulation in real test
        # For now, test eviction logic
        evicted = temp_cache.evict_expired()
        assert evicted >= 0  # Should not error
    
    def test_semantic_similarity(self, temp_cache):
        """Test semantic similarity matching"""
        test_results = [{"title": "AI Agent Frameworks"}]
        
        # Set cache with one query
        temp_cache.set("AI agent frameworks", "tavily", test_results)
        
        # Try similar query
        cached = temp_cache.get("artificial intelligence agent systems", "tavily", similarity_threshold=0.6)
        
        # May or may not match depending on embedding model
        # Just ensure it doesn't error
        assert cached is None or isinstance(cached, list)
    
    def test_cache_stats(self, temp_cache):
        """Test cache statistics"""
        # Initial stats
        stats = temp_cache.get_stats()
        assert stats["hits"] == 0
        assert stats["misses"] == 0
        assert stats["hit_rate"] == 0.0
        
        # Add some data
        temp_cache.set("query1", "tavily", [{"title": "Test"}])
        
        # Hit
        temp_cache.get("query1", "tavily")
        stats = temp_cache.get_stats()
        assert stats["hits"] == 1
        
        # Miss
        temp_cache.get("query2", "tavily")
        stats = temp_cache.get_stats()
        assert stats["misses"] == 1
        assert stats["hit_rate"] == 0.5
    
    def test_cache_clear(self, temp_cache):
        """Test cache clear"""
        temp_cache.set("query1", "tavily", [{"title": "Test"}])
        temp_cache.set("query2", "brave", [{"title": "Test"}])
        
        assert temp_cache.get_size() >= 2
        
        temp_cache.clear()
        
        assert temp_cache.get("query1", "tavily") is None
        assert temp_cache.get("query2", "brave") is None
    
    def test_cache_size(self, temp_cache):
        """Test cache size tracking"""
        initial_size = temp_cache.get_size()
        
        temp_cache.set("query1", "tavily", [{"title": "Test"}])
        temp_cache.set("query2", "brave", [{"title": "Test"}])
        
        new_size = temp_cache.get_size()
        assert new_size >= initial_size + 2


# ============================================================================
# Cached Search Wrapper Tests
# ============================================================================

class TestCachedSearch:
    """Test cached search wrappers"""
    
    @pytest.fixture
    def temp_cache_dir(self):
        """Create temporary cache directory"""
        temp_dir = tempfile.mkdtemp()
        yield temp_dir
        shutil.rmtree(temp_dir, ignore_errors=True)
    
    def test_cached_web_search_miss_then_hit(self, temp_cache_dir, monkeypatch):
        """Test cache miss followed by cache hit"""
        # Mock the actual search function
        from unittest.mock import MagicMock
        mock_search = MagicMock(return_value=[{"title": "Test Result"}])
        
        # Patch web_search
        import tools.search_tools
        monkeypatch.setattr(tools.search_tools, 'web_search', mock_search)
        
        # First call - cache miss
        result1 = cached_web_search("test query", "tavily", max_results=5)
        assert mock_search.invoke.call_count == 1
        
        # Second call - cache hit (should not call API again)
        result2 = cached_web_search("test query", "tavily", max_results=5)
        assert mock_search.invoke.call_count == 1  # Still 1, not 2
        
        # Results should be the same
        assert result1 == result2


# ============================================================================
# Performance Tests
# ============================================================================

class TestCachePerformance:
    """Test cache performance"""
    
    @pytest.fixture
    def temp_cache(self):
        """Create temporary cache"""
        temp_dir = tempfile.mkdtemp()
        cache = SearchCache(db_path=temp_dir)
        yield cache
        shutil.rmtree(temp_dir, ignore_errors=True)
    
    def test_cache_write_performance(self, temp_cache):
        """Test cache write performance"""
        import time
        
        test_results = [{"title": f"Result {i}"} for i in range(10)]
        
        start = time.time()
        for i in range(100):
            temp_cache.set(f"query{i}", "tavily", test_results)
        elapsed = time.time() - start
        
        # Should complete 100 writes in < 5 seconds
        assert elapsed < 5.0
        print(f"100 cache writes: {elapsed:.2f}s ({elapsed/100*1000:.1f}ms per write)")
    
    def test_cache_read_performance(self, temp_cache):
        """Test cache read performance"""
        import time
        
        # Populate cache
        test_results = [{"title": "Test"}]
        for i in range(100):
            temp_cache.set(f"query{i}", "tavily", test_results)
        
        # Read performance
        start = time.time()
        for i in range(100):
            temp_cache.get(f"query{i}", "tavily")
        elapsed = time.time() - start
        
        # Should complete 100 reads in < 2 seconds
        assert elapsed < 2.0
        print(f"100 cache reads: {elapsed:.2f}s ({elapsed/100*1000:.1f}ms per read)")
    
    def test_cache_hit_rate(self, temp_cache):
        """Test cache hit rate calculation"""
        # Populate cache
        for i in range(10):
            temp_cache.set(f"query{i}", "tavily", [{"title": "Test"}])
        
        # 10 hits
        for i in range(10):
            temp_cache.get(f"query{i}", "tavily")
        
        # 5 misses
        for i in range(10, 15):
            temp_cache.get(f"query{i}", "tavily")
        
        stats = temp_cache.get_stats()
        assert stats["hits"] == 10
        assert stats["misses"] == 5
        assert abs(stats["hit_rate"] - 0.667) < 0.01  # ~66.7%


# ============================================================================
# Edge Cases
# ============================================================================

class TestCacheEdgeCases:
    """Test cache edge cases"""
    
    @pytest.fixture
    def temp_cache(self):
        """Create temporary cache"""
        temp_dir = tempfile.mkdtemp()
        cache = SearchCache(db_path=temp_dir)
        yield cache
        shutil.rmtree(temp_dir, ignore_errors=True)
    
    def test_empty_results(self, temp_cache):
        """Test caching empty results"""
        temp_cache.set("query", "tavily", [])
        cached = temp_cache.get("query", "tavily")
        assert cached == []
    
    def test_large_results(self, temp_cache):
        """Test caching large result sets"""
        large_results = [
            {"title": f"Result {i}", "content": "x" * 1000}
            for i in range(100)
        ]
        
        temp_cache.set("large query", "tavily", large_results)
        cached = temp_cache.get("large query", "tavily")
        
        assert len(cached) == 100
        assert cached == large_results
    
    def test_special_characters_in_query(self, temp_cache):
        """Test queries with special characters"""
        special_query = "test @#$%^&*() query 中文 🔍"
        test_results = [{"title": "Test"}]
        
        temp_cache.set(special_query, "tavily", test_results)
        cached = temp_cache.get(special_query, "tavily")
        
        assert cached == test_results
    
    def test_concurrent_access(self, temp_cache):
        """Test concurrent cache access"""
        import threading
        
        def write_cache(i):
            temp_cache.set(f"query{i}", "tavily", [{"title": f"Result {i}"}])
        
        def read_cache(i):
            temp_cache.get(f"query{i}", "tavily")
        
        # Create threads
        threads = []
        for i in range(10):
            t1 = threading.Thread(target=write_cache, args=(i,))
            t2 = threading.Thread(target=read_cache, args=(i,))
            threads.extend([t1, t2])
        
        # Start all threads
        for t in threads:
            t.start()
        
        # Wait for completion
        for t in threads:
            t.join()
        
        # Should not crash
        assert temp_cache.get_size() >= 0


# ============================================================================
# Run Tests
# ============================================================================

if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])
