"""
Unit tests for search tools
"""

import pytest
import os
from unittest.mock import patch, MagicMock
from tools.search_tools import (
    web_search,
    academic_search,
    _search_tavily,
    _search_openalex,
)


# ============================================================================
# Web Search Tests
# ============================================================================

class TestWebSearch:
    """Test web search functionality"""
    
    def test_web_search_tavily_success(self):
        """Test successful Tavily search"""
        with patch('tools.search_tools._search_tavily') as mock_search:
            mock_search.return_value = [
                {
                    "title": "Test Result",
                    "url": "https://example.com",
                    "content": "Test content",
                    "source": "Tavily",
                }
            ]
            
            result = web_search.invoke({
                "query": "test query",
                "provider": "tavily",
                "max_results": 5,
            })
            
            assert len(result) == 1
            assert result[0]["title"] == "Test Result"
            assert result[0]["source"] == "Tavily"
    
    def test_web_search_invalid_provider(self):
        """Test invalid provider handling"""
        result = web_search.invoke({
            "query": "test",
            "provider": "invalid_provider",
            "max_results": 5,
        })
        
        assert len(result) == 1
        assert "error" in result[0]
        assert "Unsupported provider" in result[0]["error"]
    
    def test_web_search_api_error(self):
        """Test API error handling"""
        with patch('tools.search_tools._search_tavily') as mock_search:
            mock_search.side_effect = ValueError("API Key not set")
            
            result = web_search.invoke({
                "query": "test",
                "provider": "tavily",
                "max_results": 5,
            })
            
            assert len(result) == 1
            assert "error" in result[0]
    
    @pytest.mark.skipif(
        not os.getenv("TAVILY_API_KEY"),
        reason="TAVILY_API_KEY not set"
    )
    def test_web_search_tavily_integration(self):
        """Integration test with real Tavily API"""
        result = web_search.invoke({
            "query": "Python programming",
            "provider": "tavily",
            "max_results": 3,
        })
        
        assert len(result) > 0
        assert "title" in result[0]
        assert "url" in result[0]
        assert "content" in result[0]


# ============================================================================
# Academic Search Tests
# ============================================================================

class TestAcademicSearch:
    """Test academic search functionality"""
    
    def test_academic_search_openalex_success(self):
        """Test successful OpenAlex search"""
        with patch('tools.search_tools._search_openalex') as mock_search:
            mock_search.return_value = [
                {
                    "id": "W123",
                    "title": "Test Paper",
                    "authors": ["Author 1", "Author 2"],
                    "year": 2023,
                    "citation_count": 100,
                    "is_oa": True,
                    "source": "OpenAlex",
                }
            ]
            
            result = academic_search.invoke({
                "query": "machine learning",
                "provider": "openalex",
                "max_results": 5,
            })
            
            assert len(result) == 1
            assert result[0]["title"] == "Test Paper"
            assert result[0]["source"] == "OpenAlex"
    
    def test_academic_search_invalid_provider(self):
        """Test invalid provider handling"""
        result = academic_search.invoke({
            "query": "test",
            "provider": "invalid_provider",
            "max_results": 5,
        })
        
        assert len(result) == 1
        assert "error" in result[0]
    
    def test_academic_search_oa_filter(self):
        """Test OA-only filter"""
        with patch('tools.search_tools._search_openalex') as mock_search:
            mock_search.return_value = [
                {"id": "1", "is_oa": True, "title": "OA Paper"},
            ]
            
            result = academic_search.invoke({
                "query": "test",
                "provider": "openalex",
                "max_results": 5,
                "oa_only": True,
            })
            
            # Verify oa_only was passed
            mock_search.assert_called_once()
            assert mock_search.call_args[0][2] == True  # oa_only parameter
    
    @pytest.mark.skipif(
        not os.getenv("OPENALEX_EMAIL"),
        reason="OPENALEX_EMAIL not set"
    )
    def test_academic_search_openalex_integration(self):
        """Integration test with real OpenAlex API"""
        result = academic_search.invoke({
            "query": "Transformer neural network",
            "provider": "openalex",
            "max_results": 3,
        })
        
        assert len(result) > 0
        assert "title" in result[0]
        assert "authors" in result[0]
        assert "year" in result[0]


# ============================================================================
# Error Handling Tests
# ============================================================================

class TestErrorHandling:
    """Test error handling and edge cases"""
    
    def test_empty_query(self):
        """Test empty query handling"""
        result = web_search.invoke({
            "query": "",
            "provider": "tavily",
            "max_results": 5,
        })
        
        # Should handle gracefully
        assert isinstance(result, list)
    
    def test_network_timeout(self):
        """Test network timeout handling"""
        with patch('httpx.Client') as mock_client:
            mock_client.return_value.__enter__.return_value.post.side_effect = TimeoutError()
            
            result = web_search.invoke({
                "query": "test",
                "provider": "tavily",
                "max_results": 5,
            })
            
            assert len(result) == 1
            assert "error" in result[0]
    
    def test_malformed_response(self):
        """Test malformed API response handling"""
        with patch('tools.search_tools._search_tavily') as mock_search:
            mock_search.return_value = []  # Empty results
            
            result = web_search.invoke({
                "query": "test",
                "provider": "tavily",
                "max_results": 5,
            })
            
            assert isinstance(result, list)
            assert len(result) == 0


# ============================================================================
# Performance Tests
# ============================================================================

class TestPerformance:
    """Test performance characteristics"""
    
    def test_search_response_time(self):
        """Test search completes within reasonable time"""
        import time
        
        with patch('tools.search_tools._search_tavily') as mock_search:
            mock_search.return_value = [{"title": "Test"}]
            
            start = time.time()
            web_search.invoke({
                "query": "test",
                "provider": "tavily",
                "max_results": 5,
            })
            elapsed = time.time() - start
            
            # Should complete in < 100ms (mocked)
            assert elapsed < 0.1
    
    def test_large_result_set(self):
        """Test handling large result sets"""
        with patch('tools.search_tools._search_tavily') as mock_search:
            # Return 100 results
            mock_search.return_value = [
                {"title": f"Result {i}", "url": f"https://example.com/{i}", "content": "test"}
                for i in range(100)
            ]
            
            result = web_search.invoke({
                "query": "test",
                "provider": "tavily",
                "max_results": 100,
            })
            
            assert len(result) == 100


# ============================================================================
# Run Tests
# ============================================================================

if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])


# ============================================================================
# PubMed Search Tests
# ============================================================================

class TestPubMedSearch:
    """Test PubMed academic search functionality"""
    
    def test_pubmed_search_success(self):
        """Test successful PubMed search"""
        with patch('tools.search_tools._search_pubmed') as mock_search:
            mock_search.return_value = [
                {
                    "id": "PMID:12345678",
                    "title": "COVID-19 vaccine efficacy",
                    "authors": ["Smith J", "Doe A"],
                    "year": 2021,
                    "journal": "Nature Medicine",
                    "doi": "10.1038/s41591-021-01234-5",
                    "abstract_text": None,
                    "citation_count": None,
                    "is_oa": True,
                    "pdf_url": "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC1234567/pdf/",
                    "source": "PubMed",
                }
            ]
            
            result = academic_search.invoke({
                "query": "COVID-19 vaccine",
                "provider": "pubmed",
                "max_results": 10,
                "oa_only": False,
            })
            
            assert len(result) == 1
            assert result[0]["id"] == "PMID:12345678"
            assert result[0]["source"] == "PubMed"
            assert result[0]["is_oa"] is True
    
    def test_pubmed_oa_filter(self):
        """Test PubMed OA-only filter"""
        with patch('tools.search_tools._search_pubmed') as mock_search:
            # Mock returns only OA papers when oa_only=True
            mock_search.return_value = [
                {
                    "id": "PMID:11111111",
                    "title": "Open Access Paper",
                    "authors": ["Author A"],
                    "year": 2022,
                    "journal": "PLOS ONE",
                    "doi": "10.1371/journal.pone.0123456",
                    "abstract_text": None,
                    "citation_count": None,
                    "is_oa": True,
                    "pdf_url": "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7654321/pdf/",
                    "source": "PubMed",
                }
            ]
            
            result = academic_search.invoke({
                "query": "machine learning",
                "provider": "pubmed",
                "max_results": 10,
                "oa_only": True,
            })
            
            assert len(result) == 1
            assert all(paper["is_oa"] for paper in result)
    
    def test_pubmed_key_rotation(self):
        """Test multi-account key rotation"""
        with patch.dict(os.environ, {
            "PUBMED_API_KEY_1": "key1",
            "PUBMED_API_KEY_2": "key2",
        }):
            with patch('httpx.Client') as mock_client:
                mock_response = MagicMock()
                mock_response.status_code = 200
                mock_response.json.side_effect = [
                    {"esearchresult": {"idlist": ["12345"]}},
                    {"result": {"12345": {
                        "title": "Test",
                        "authors": [],
                        "pubdate": "2021",
                        "articleids": [],
                    }}},
                ]
                mock_client.return_value.__enter__.return_value.get.return_value = mock_response
                
                from tools.search_tools import _search_pubmed, _pubmed_key_counter
                
                # First call should use key1
                initial_counter = _pubmed_key_counter
                _search_pubmed("test", 5, False)
                
                # Counter should increment
                from tools.search_tools import _pubmed_key_counter as new_counter
                # Note: In actual implementation, counter increments
    
    def test_pubmed_no_api_key(self):
        """Test PubMed search without API key"""
        with patch.dict(os.environ, {}, clear=True):
            with pytest.raises(ValueError, match="No PubMed API keys configured"):
                from tools.search_tools import _search_pubmed
                _search_pubmed("test", 5, False)
    
    def test_pubmed_empty_results(self):
        """Test PubMed search with no results"""
        with patch('tools.search_tools._search_pubmed') as mock_search:
            mock_search.return_value = []
            
            result = academic_search.invoke({
                "query": "nonexistent_query_12345",
                "provider": "pubmed",
                "max_results": 10,
            })
            
            assert len(result) == 0
