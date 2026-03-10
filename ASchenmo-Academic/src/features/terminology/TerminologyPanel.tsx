/**
 * TerminologyPanel - Terminology search and translation panel
 */

import React, { useState } from 'react';
import { TerminologyCard } from './TerminologyCard';
import {
  searchTerminology,
  translateTerminology,
  getTerminologyDefinition,
} from '../../services/terminologyService';
import type { TerminologyResult, TranslationResult, DefinitionResult } from '../../types/terminology';

interface TerminologyPanelProps {
  onTermSelect?: (term: { labelZh?: string; labelEn?: string; qid: string }) => void;
  onClose?: () => void;
}

export function TerminologyPanel({ onTermSelect, onClose }: TerminologyPanelProps) {
  const [query, setQuery] = useState('');
  const [language, setLanguage] = useState<'zh' | 'en' | 'both'>('both');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<TerminologyResult[]>([]);
  const [translation, setTranslation] = useState<TranslationResult | null>(null);
  const [definition, setDefinition] = useState<DefinitionResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'search' | 'translate' | 'define'>('search');

  const handleSearch = async () => {
    if (!query.trim()) return;

    setLoading(true);
    setError(null);
    setResults([]);

    try {
      const searchResults = await searchTerminology({
        query,
        language,
        maxResults: 10,
      });

      setResults(searchResults);
    } catch (err) {
      setError(err instanceof Error ? err.message : '搜索失败');
    } finally {
      setLoading(false);
    }
  };

  const handleTranslate = async () => {
    if (!query.trim()) return;

    setLoading(true);
    setError(null);
    setTranslation(null);

    try {
      const sourceLang = language === 'en' ? 'en' : 'zh';
      const targetLang = sourceLang === 'zh' ? 'en' : 'zh';

      const result = await translateTerminology({
        term: query,
        sourceLang,
        targetLang,
      });

      setTranslation(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : '翻译失败');
    } finally {
      setLoading(false);
    }
  };

  const handleDefine = async () => {
    if (!query.trim()) return;

    setLoading(true);
    setError(null);
    setDefinition(null);

    try {
      const lang = language === 'en' ? 'en' : 'zh';
      const result = await getTerminologyDefinition({
        term: query,
        language: lang,
      });

      setDefinition(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : '获取定义失败');
    } finally {
      setLoading(false);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      if (activeTab === 'search') handleSearch();
      else if (activeTab === 'translate') handleTranslate();
      else handleDefine();
    }
  };

  const handleTermSelect = (result: TerminologyResult) => {
    if (onTermSelect) {
      onTermSelect({
        labelZh: result.labelZh,
        labelEn: result.labelEn,
        qid: result.qid,
      });
    }
  };

  return (
    <div
      style={{
        width: '400px',
        maxHeight: '600px',
        backgroundColor: '#ffffff',
        border: '1px solid #e5e7eb',
        borderRadius: '8px',
        boxShadow: '0 4px 12px rgba(0, 0, 0, 0.1)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: '16px',
          borderBottom: '1px solid #e5e7eb',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: '#1f2937' }}>
          📚 术语查询
        </h3>
        {onClose && (
          <button
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              fontSize: '20px',
              cursor: 'pointer',
              color: '#6b7280',
              padding: '0 4px',
            }}
          >
            ×
          </button>
        )}
      </div>

      {/* Tabs */}
      <div
        style={{
          display: 'flex',
          borderBottom: '1px solid #e5e7eb',
          backgroundColor: '#f9fafb',
        }}
      >
        {[
          { key: 'search', label: '搜索' },
          { key: 'translate', label: '翻译' },
          { key: 'define', label: '定义' },
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key as any)}
            style={{
              flex: 1,
              padding: '10px',
              border: 'none',
              backgroundColor: activeTab === tab.key ? '#ffffff' : 'transparent',
              borderBottom: activeTab === tab.key ? '2px solid #3b82f6' : '2px solid transparent',
              color: activeTab === tab.key ? '#3b82f6' : '#6b7280',
              fontSize: '14px',
              fontWeight: activeTab === tab.key ? 600 : 400,
              cursor: 'pointer',
              transition: 'all 0.2s',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Search Input */}
      <div style={{ padding: '16px', borderBottom: '1px solid #e5e7eb' }}>
        <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyPress={handleKeyPress}
            placeholder={
              activeTab === 'search'
                ? '输入术语...'
                : activeTab === 'translate'
                ? '输入要翻译的术语...'
                : '输入术语获取定义...'
            }
            style={{
              flex: 1,
              padding: '8px 12px',
              border: '1px solid #d1d5db',
              borderRadius: '6px',
              fontSize: '14px',
              outline: 'none',
            }}
            onFocus={(e) => {
              e.currentTarget.style.borderColor = '#3b82f6';
            }}
            onBlur={(e) => {
              e.currentTarget.style.borderColor = '#d1d5db';
            }}
          />
          <button
            onClick={
              activeTab === 'search'
                ? handleSearch
                : activeTab === 'translate'
                ? handleTranslate
                : handleDefine
            }
            disabled={loading || !query.trim()}
            style={{
              padding: '8px 16px',
              backgroundColor: loading || !query.trim() ? '#e5e7eb' : '#3b82f6',
              color: '#ffffff',
              border: 'none',
              borderRadius: '6px',
              fontSize: '14px',
              fontWeight: 500,
              cursor: loading || !query.trim() ? 'not-allowed' : 'pointer',
              transition: 'background-color 0.2s',
            }}
          >
            {loading ? '...' : activeTab === 'search' ? '搜索' : activeTab === 'translate' ? '翻译' : '查询'}
          </button>
        </div>

        {/* Language Selector */}
        <div style={{ display: 'flex', gap: '8px' }}>
          {['zh', 'en', 'both'].map((lang) => (
            <button
              key={lang}
              onClick={() => setLanguage(lang as any)}
              style={{
                padding: '4px 12px',
                fontSize: '12px',
                border: '1px solid #d1d5db',
                borderRadius: '4px',
                backgroundColor: language === lang ? '#3b82f6' : '#ffffff',
                color: language === lang ? '#ffffff' : '#6b7280',
                cursor: 'pointer',
                transition: 'all 0.2s',
              }}
            >
              {lang === 'zh' ? '中文' : lang === 'en' ? 'English' : '双语'}
            </button>
          ))}
        </div>
      </div>

      {/* Results */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '16px' }}>
        {error && (
          <div
            style={{
              padding: '12px',
              backgroundColor: '#fef2f2',
              border: '1px solid #fecaca',
              borderRadius: '6px',
              color: '#dc2626',
              fontSize: '14px',
            }}
          >
            {error}
          </div>
        )}

        {activeTab === 'search' && results.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {results.map((result) => (
              <TerminologyCard
                key={result.qid}
                data={result}
                onSelect={() => handleTermSelect(result)}
              />
            ))}
          </div>
        )}

        {activeTab === 'translate' && translation && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div
              style={{
                padding: '16px',
                backgroundColor: '#f0f9ff',
                border: '1px solid #bfdbfe',
                borderRadius: '8px',
              }}
            >
              <div style={{ marginBottom: '12px' }}>
                <div style={{ fontSize: '12px', color: '#6b7280', marginBottom: '4px' }}>原文</div>
                <div style={{ fontSize: '16px', fontWeight: 600, color: '#1f2937' }}>
                  {translation.source}
                </div>
              </div>
              <div style={{ marginBottom: '12px' }}>
                <div style={{ fontSize: '12px', color: '#6b7280', marginBottom: '4px' }}>译文</div>
                <div style={{ fontSize: '16px', fontWeight: 600, color: '#3b82f6' }}>
                  {translation.target}
                </div>
              </div>
              {translation.description && (
                <div>
                  <div style={{ fontSize: '12px', color: '#6b7280', marginBottom: '4px' }}>描述</div>
                  <div style={{ fontSize: '14px', color: '#4b5563' }}>{translation.description}</div>
                </div>
              )}
              <div style={{ marginTop: '12px', fontSize: '11px', color: '#9ca3af' }}>
                QID: {translation.qid} | 置信度: {translation.confidence}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'define' && definition && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div
              style={{
                padding: '16px',
                backgroundColor: '#f0fdf4',
                border: '1px solid #bbf7d0',
                borderRadius: '8px',
              }}
            >
              <h4 style={{ margin: '0 0 12px 0', fontSize: '16px', fontWeight: 600, color: '#1f2937' }}>
                {definition.term}
              </h4>
              <p style={{ margin: '0 0 12px 0', fontSize: '14px', color: '#4b5563', lineHeight: '1.6' }}>
                {definition.summary}
              </p>
              <a
                href={definition.url}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  fontSize: '13px',
                  color: '#10b981',
                  textDecoration: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <span>📖</span>
                <span>查看完整定义</span>
              </a>
            </div>
          </div>
        )}

        {!loading && !error && results.length === 0 && !translation && !definition && (
          <div
            style={{
              textAlign: 'center',
              padding: '40px 20px',
              color: '#9ca3af',
              fontSize: '14px',
            }}
          >
            {activeTab === 'search' && '输入术语开始搜索'}
            {activeTab === 'translate' && '输入术语进行翻译'}
            {activeTab === 'define' && '输入术语获取定义'}
          </div>
        )}
      </div>
    </div>
  );
}
