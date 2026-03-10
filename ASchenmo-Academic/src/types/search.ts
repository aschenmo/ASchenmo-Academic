/**
 * Search module type definitions
 */

export interface WebSearchEngine {
  id: string;
  name: string;
  type: 'api' | 'custom';
  enabled: boolean;
  apiKey: string;
  baseUrl: string;
  priority: number;
  icon: string;
  color: string;
  description?: string;
  apiKeyLink?: string;
}

export interface AcademicSearchEngine {
  id: string;
  name: string;
  enabled: boolean;
  apiKey: string;
  baseUrl: string;
  requiresKey: boolean;
  icon: string;
  color: string;
  description?: string;
  apiKeyLink?: string;
}

export interface SearchOptions {
  maxResults?: number;
  searchDepth?: 'basic' | 'advanced';
  includeAnswer?: boolean;
}

export interface AcademicSearchOptions {
  maxResults?: number;
  oaOnly?: boolean;
  yearFrom?: number;
  yearTo?: number;
}

export interface SearchResult {
  title: string;
  url: string;
  content: string;
  source: string;
  score?: number;
  publishedDate?: string;
}

export interface AcademicPaper {
  id: string;
  title: string;
  authors: string[];
  year: number;
  journal?: string;
  doi?: string;
  abstractText?: string;
  citationCount?: number;
  isOA: boolean;
  pdfUrl?: string;
  source: string;
}

export interface ConnectionTestResult {
  ok: boolean;
  error?: string;
  latencyMs?: number;
  modelCount?: number;
}

export type CitationFormat = 'bibtex' | 'apa' | 'mla' | 'gb7714';

export interface Citation {
  type: 'web' | 'paper';
  title: string;
  url?: string;
  authors?: string[];
  year?: number;
  journal?: string;
  doi?: string;
}
