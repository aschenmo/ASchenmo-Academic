import { describe, it, expect } from 'vitest';
import {
  stripForbiddenParams,
  assertMcpNames,
  assertSourceTargets,
  assertBackgroundStore,
} from '../src/lib/strip-params';

describe('stripForbiddenParams', () => {
  it('strips temperature and friends', () => {
    const { cleaned, stripped } = stripForbiddenParams({
      agent: 'antigravity-preview-05-2026',
      temperature: 0.7,
      top_p: 0.9,
      input: 'hi',
    });
    expect(cleaned.temperature).toBeUndefined();
    expect(cleaned.top_p).toBeUndefined();
    expect(cleaned.input).toBe('hi');
    expect(stripped).toContain('temperature');
    expect(stripped).toContain('top_p');
  });

  it('strips nested generation_config', () => {
    const { cleaned, stripped } = stripForbiddenParams({
      generation_config: { temperature: 1, foo: 1 },
    });
    expect(
      (cleaned.generation_config as Record<string, unknown>).temperature,
    ).toBeUndefined();
    expect(stripped.some((s) => s.includes('temperature'))).toBe(true);
  });
});

describe('assertMcpNames', () => {
  it('rejects invalid MCP names', () => {
    expect(() =>
      assertMcpNames({
        tools: [{ type: 'mcp', name: 'Bad Name!' }],
      }),
    ).toThrow(/Invalid MCP name/);
  });

  it('allows valid names', () => {
    expect(() =>
      assertMcpNames({
        tools: [{ type: 'mcp', name: 'my_tool-1' }],
      }),
    ).not.toThrow();
  });
});

describe('assertSourceTargets', () => {
  it('rejects target=/', () => {
    expect(() =>
      assertSourceTargets({
        environment: { sources: [{ target: '/' }] },
      }),
    ).toThrow(/must not be/);
  });
});

describe('assertBackgroundStore', () => {
  it('rejects background without store', () => {
    expect(() =>
      assertBackgroundStore({ background: true, store: false }),
    ).toThrow(/store/);
  });
});
