/**
 * Unit tests for searchService
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { searchWeb, searchAcademic, SearchError } from '../searchService';
import * as tauriClient from '../tauri-client';

// Mock tauri-client
vi.mock('../tauri-client', () => ({
  ipcInvoke: vi.fn(),
}));

describe('searchService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('searchWeb', () => {
    it('should return search results on success', async () => {
      const mockResults = [
        {
          title: 'Test Result',
          url: 'https://example.com',
          content: 'Test content',
          source: 'Tavily',
        },
      ];

      vi.mocked(tauriClient.ipcInvoke).mockResolvedValue(mockResults);

      const results = await searchWeb('test query', 'tavily');

      expect(results).toEqual(mockResults);
      expect(tauriClient.ipcInvoke).toHaveBeenCalledWith('search_web', {
        query: 'test query',
        provider: 'tavily',
        options: {},
      });
    });

    it('should throw SearchError on empty query', async () => {
      await expect(searchWeb('', 'tavily')).rejects.toThrow(SearchError);
      await expect(searchWeb('   ', 'tavily')).rejects.toThrow('搜索查询不能为空');
    });

    it('should handle API errors gracefully', async () => {
      vi.mocked(tauriClient.ipcInvoke).mockRejectedValue(new Error('API Error'));

      await expect(searchWeb('test', 'tavily')).rejects.toThrow(SearchError);
    });

    it('should pass options correctly', async () => {
      vi.mocked(tauriClient.ipcInvoke).mockResolvedValue([]);

      await searchWeb('test', 'tavily', { maxResults: 10, searchDepth: 'advanced' });

      expect(tauriClient.ipcInvoke).toHaveBeenCalledWith('search_web', {
        query: 'test',
        provider: 'tavily',
        options: { maxResults: 10, searchDepth: 'advanced' },
      });
    });

    it('should handle network errors', async () => {
      const networkError = new TypeError('fetch failed');
      vi.mocked(tauriClient.ipcInvoke).mockRejectedValue(networkError);

      await expect(searchWeb('test', 'tavily')).rejects.toThrow('网络连接失败');
    });
  });

  describe('searchAcademic', () => {
    it('should return academic papers on success', async () => {
      const mockPapers = [
        {
          id: 'W123',
          title: 'Test Paper',
          authors: ['Author 1', 'Author 2'],
          year: 2023,
          journal: 'Test Journal',
          doi: '10.1234/test',
          citationCount: 100,
          isOA: true,
          source: 'OpenAlex',
        },
      ];

      vi.mocked(tauriClient.ipcInvoke).mockResolvedValue(mockPapers);

      const results = await searchAcademic('machine learning', 'openalex');

      expect(results).toEqual(mockPapers);
      expect(tauriClient.ipcInvoke).toHaveBeenCalledWith('search_academic', {
        query: 'machine learning',
        provider: 'openalex',
        options: {},
      });
    });

    it('should throw SearchError on empty query', async () => {
      await expect(searchAcademic('', 'openalex')).rejects.toThrow(SearchError);
    });

    it('should pass academic options correctly', async () => {
      vi.mocked(tauriClient.ipcInvoke).mockResolvedValue([]);

      await searchAcademic('test', 'openalex', {
        maxResults: 20,
        oaOnly: true,
        yearFrom: 2020,
        yearTo: 2024,
      });

      expect(tauriClient.ipcInvoke).toHaveBeenCalledWith('search_academic', {
        query: 'test',
        provider: 'openalex',
        options: {
          maxResults: 20,
          oaOnly: true,
          yearFrom: 2020,
          yearTo: 2024,
        },
      });
    });

    it('should handle API errors', async () => {
      vi.mocked(tauriClient.ipcInvoke).mockRejectedValue(new Error('API Error'));

      await expect(searchAcademic('test', 'openalex')).rejects.toThrow(SearchError);
    });
  });

  describe('SearchError', () => {
    it('should create error with correct properties', () => {
      const error = new SearchError('Test error', 'TEST_CODE', 'tavily', true);

      expect(error.message).toBe('Test error');
      expect(error.code).toBe('TEST_CODE');
      expect(error.provider).toBe('tavily');
      expect(error.retryable).toBe(true);
      expect(error.name).toBe('SearchError');
    });

    it('should default retryable to false', () => {
      const error = new SearchError('Test error', 'TEST_CODE', 'tavily');

      expect(error.retryable).toBe(false);
    });
  });
});
