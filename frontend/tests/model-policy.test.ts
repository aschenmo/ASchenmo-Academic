import { describe, expect, it } from 'vitest';
import {
  defaultModel,
  modelRetryChain,
  isRetryableUpstreamBody,
} from '../src/lib/model-policy';

describe('model-policy', () => {
  it('defaults match free-tier plan', () => {
    expect(defaultModel('chat')).toBe('gemini-3.1-flash-lite');
    expect(defaultModel('web')).toBe('gemini-2.5-flash');
    expect(defaultModel('embedding')).toBe('gemini-embedding-2');
  });

  it('puts requested model first then fallbacks', () => {
    const chain = modelRetryChain('gemini-3.1-flash-lite-preview', 'chat');
    expect(chain[0]).toBe('gemini-3.1-flash-lite-preview');
    expect(chain).toContain('gemini-3.1-flash-lite');
    expect(chain.length).toBeGreaterThan(2);
  });

  it('web role chain starts with 2.5 flash', () => {
    const chain = modelRetryChain(undefined, 'web');
    expect(chain[0]).toBe('gemini-2.5-flash');
  });

  it('detects high-demand bodies as retryable', () => {
    expect(isRetryableUpstreamBody('This model is currently experiencing high demand')).toBe(
      true,
    );
    expect(isRetryableUpstreamBody('No available channel for model')).toBe(true);
    expect(isRetryableUpstreamBody('invalid api key')).toBe(false);
  });
});
