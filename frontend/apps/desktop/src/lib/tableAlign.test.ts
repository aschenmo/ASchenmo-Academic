import { describe, expect, it } from 'vitest';
import {
  inferColumnAlign,
  isNumericCell,
  planTableAlign,
  normalizeExplicitAlign,
} from './tableAlign';

describe('isNumericCell', () => {
  it('accepts common scientific / finance forms', () => {
    expect(isNumericCell('12')).toBe(true);
    expect(isNumericCell('3.14')).toBe(true);
    expect(isNumericCell('-0.02')).toBe(true);
    expect(isNumericCell('12.5%')).toBe(true);
    expect(isNumericCell('1,234.5')).toBe(true);
    expect(isNumericCell('1e-3')).toBe(true);
    expect(isNumericCell('n/a')).toBe(true);
    expect(isNumericCell('—')).toBe(true);
  });

  it('rejects prose', () => {
    expect(isNumericCell('mean arterial pressure')).toBe(false);
    expect(isNumericCell('Group A')).toBe(false);
  });
});

describe('inferColumnAlign', () => {
  it('right-aligns numeric majority', () => {
    expect(inferColumnAlign(['1', '2', '3', 'label'])).toBe('right');
  });

  it('left-aligns long text', () => {
    expect(
      inferColumnAlign([
        'This is a reasonably long description of a method step.',
        'Another long cell that should not be centered for readability.',
      ]),
    ).toBe('left');
  });

  it('centers short mixed labels by default', () => {
    expect(inferColumnAlign(['A', 'B', 'C'])).toBe('center');
  });
});

describe('planTableAlign', () => {
  it('plans per-column for header + body', () => {
    const plan = planTableAlign([
      ['Group', 'n', 'Description'],
      ['A', '12', 'Short'],
      ['B', '15', 'Also short'],
    ]);
    expect(plan.columns[0]).toBe('center');
    expect(plan.columns[1]).toBe('right');
    // short labels → center
    expect(plan.columns[2]).toBe('center');
  });
});

describe('normalizeExplicitAlign', () => {
  it('maps html align tokens', () => {
    expect(normalizeExplicitAlign('LEFT')).toBe('left');
    expect(normalizeExplicitAlign('center')).toBe('center');
    expect(normalizeExplicitAlign('right')).toBe('right');
    expect(normalizeExplicitAlign('weird')).toBe(null);
  });
});
