/**
 * Terminology module type definitions
 * Wikidata/Wikipedia integration for scientific terminology
 */

export interface TerminologyResult {
  qid: string;
  labelZh?: string;
  labelEn?: string;
  descriptionZh?: string;
  descriptionEn?: string;
  aliases: string[];
  url: string;
}

export interface TranslationResult {
  source: string;
  target: string;
  qid: string;
  description?: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface DefinitionResult {
  term: string;
  summary: string;
  url: string;
  pageId?: number;
  language: 'zh' | 'en';
}

export interface TerminologyDetails {
  qid: string;
  labelZh?: string;
  labelEn?: string;
  descriptionZh?: string;
  descriptionEn?: string;
  aliasesZh: string[];
  aliasesEn: string[];
  wikipediaZh?: string;
  wikipediaEn?: string;
  propertiesCount: number;
}

export type TerminologyLanguage = 'zh' | 'en' | 'both';

export interface TerminologySearchOptions {
  query: string;
  language?: TerminologyLanguage;
  maxResults?: number;
}

export interface TerminologyTranslateOptions {
  term: string;
  sourceLang: 'zh' | 'en';
  targetLang: 'zh' | 'en';
}

export interface TerminologyDefinitionOptions {
  term: string;
  language: 'zh' | 'en';
}

export interface TerminologyDetailsOptions {
  qid: string;
  language?: TerminologyLanguage;
}

// Terminology card display data
export interface TerminologyCard {
  qid: string;
  primaryLabel: string;
  secondaryLabel?: string;
  description: string;
  aliases: string[];
  wikipediaUrl?: string;
  confidence?: 'high' | 'medium' | 'low';
}

// Terminology glossary entry
export interface GlossaryEntry {
  termZh: string;
  termEn: string;
  qid: string;
  descriptionZh?: string;
  descriptionEn?: string;
  category?: string;
  tags?: string[];
}
