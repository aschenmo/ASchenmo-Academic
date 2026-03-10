/**
 * TerminologyCard - Display terminology information
 */

import type { TerminologyResult, TerminologyDetails } from '../../types/terminology';

interface TerminologyCardProps {
  data: TerminologyResult | TerminologyDetails;
  compact?: boolean;
  onSelect?: (qid: string) => void;
}

export function TerminologyCard({ data, compact = false, onSelect }: TerminologyCardProps) {
  const labelZh = data.labelZh || '';
  const labelEn = data.labelEn || '';
  const descriptionZh = data.descriptionZh || '';
  const descriptionEn = data.descriptionEn || '';

  const aliases = 'aliases' in data ? data.aliases : [];
  const wikipediaZh = 'wikipediaZh' in data ? data.wikipediaZh : undefined;
  const wikipediaEn = 'wikipediaEn' in data ? data.wikipediaEn : undefined;

  const handleClick = () => {
    if (onSelect) {
      onSelect(data.qid);
    }
  };

  if (compact) {
    return (
      <div
        className="terminology-card-compact"
        onClick={handleClick}
        style={{
          padding: '8px 12px',
          border: '1px solid #e5e7eb',
          borderRadius: '6px',
          cursor: onSelect ? 'pointer' : 'default',
          transition: 'all 0.2s',
          backgroundColor: '#ffffff',
        }}
        onMouseEnter={(e) => {
          if (onSelect) {
            e.currentTarget.style.borderColor = '#3b82f6';
            e.currentTarget.style.boxShadow = '0 2px 8px rgba(59, 130, 246, 0.1)';
          }
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.borderColor = '#e5e7eb';
          e.currentTarget.style.boxShadow = 'none';
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '14px', fontWeight: 500, color: '#1f2937' }}>
            {labelZh || labelEn}
          </span>
          {labelZh && labelEn && (
            <span style={{ fontSize: '12px', color: '#6b7280' }}>
              {labelEn}
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="terminology-card"
      onClick={handleClick}
      style={{
        padding: '16px',
        border: '1px solid #e5e7eb',
        borderRadius: '8px',
        cursor: onSelect ? 'pointer' : 'default',
        transition: 'all 0.2s',
        backgroundColor: '#ffffff',
      }}
      onMouseEnter={(e) => {
        if (onSelect) {
          e.currentTarget.style.borderColor = '#3b82f6';
          e.currentTarget.style.boxShadow = '0 4px 12px rgba(59, 130, 246, 0.15)';
        }
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.borderColor = '#e5e7eb';
        e.currentTarget.style.boxShadow = 'none';
      }}
    >
      {/* Header */}
      <div style={{ marginBottom: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', marginBottom: '4px' }}>
          {labelZh && (
            <span style={{ fontSize: '18px', fontWeight: 600, color: '#1f2937' }}>
              {labelZh}
            </span>
          )}
          {labelEn && (
            <span style={{ fontSize: '16px', fontWeight: 500, color: '#6b7280' }}>
              {labelEn}
            </span>
          )}
        </div>

        <div style={{ fontSize: '11px', color: '#9ca3af', fontFamily: 'monospace' }}>
          {data.qid}
        </div>
      </div>

      {/* Description */}
      {(descriptionZh || descriptionEn) && (
        <div style={{ marginBottom: '12px' }}>
          {descriptionZh && (
            <p style={{ fontSize: '14px', color: '#4b5563', margin: '0 0 4px 0', lineHeight: '1.5' }}>
              {descriptionZh}
            </p>
          )}
          {descriptionEn && descriptionZh !== descriptionEn && (
            <p style={{ fontSize: '13px', color: '#6b7280', margin: 0, lineHeight: '1.5' }}>
              {descriptionEn}
            </p>
          )}
        </div>
      )}

      {/* Aliases */}
      {aliases.length > 0 && (
        <div style={{ marginBottom: '12px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {aliases.slice(0, 5).map((alias, index) => (
              <span
                key={index}
                style={{
                  padding: '2px 8px',
                  fontSize: '12px',
                  color: '#6b7280',
                  backgroundColor: '#f3f4f6',
                  borderRadius: '4px',
                }}
              >
                {alias}
              </span>
            ))}
            {aliases.length > 5 && (
              <span
                style={{
                  padding: '2px 8px',
                  fontSize: '12px',
                  color: '#9ca3af',
                  backgroundColor: '#f9fafb',
                  borderRadius: '4px',
                }}
              >
                +{aliases.length - 5}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Wikipedia Links */}
      {(wikipediaZh || wikipediaEn) && (
        <div style={{ display: 'flex', gap: '12px', paddingTop: '12px', borderTop: '1px solid #f3f4f6' }}>
          {wikipediaZh && (
            <a
              href={wikipediaZh}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              style={{
                fontSize: '13px',
                color: '#3b82f6',
                textDecoration: 'none',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.textDecoration = 'underline';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.textDecoration = 'none';
              }}
            >
              <span>📖</span>
              <span>中文维基</span>
            </a>
          )}
          {wikipediaEn && (
            <a
              href={wikipediaEn}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              style={{
                fontSize: '13px',
                color: '#3b82f6',
                textDecoration: 'none',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.textDecoration = 'underline';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.textDecoration = 'none';
              }}
            >
              <span>📖</span>
              <span>English Wiki</span>
            </a>
          )}
        </div>
      )}
    </div>
  );
}
