"""
Cache Module
"""

from .search_cache import (
    SearchCache,
    get_cache,
    cached_web_search,
    cached_academic_search,
    run_cache_maintenance,
)

__all__ = [
    "SearchCache",
    "get_cache",
    "cached_web_search",
    "cached_academic_search",
    "run_cache_maintenance",
]
