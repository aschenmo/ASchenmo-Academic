import { describe, expect, it } from 'vitest';
import {
  extractUpstreamOutput,
  isSuccessUpstreamStatus,
  isTerminalUpstreamStatus,
} from '../src/lib/task-result';

describe('task-result helpers', () => {
  it('extracts output_text', () => {
    expect(extractUpstreamOutput({ output_text: ' hello ' })).toBe('hello');
  });

  it('extracts model_output steps', () => {
    const text = extractUpstreamOutput({
      steps: [
        {
          type: 'model_output',
          content: [{ type: 'text', text: 'line1' }, { type: 'text', text: 'line2' }],
        },
      ],
    });
    expect(text).toContain('line1');
    expect(text).toContain('line2');
  });

  it('status helpers', () => {
    expect(isTerminalUpstreamStatus('completed')).toBe(true);
    expect(isTerminalUpstreamStatus('in_progress')).toBe(false);
    expect(isSuccessUpstreamStatus('succeeded')).toBe(true);
    expect(isSuccessUpstreamStatus('failed')).toBe(false);
  });
});
