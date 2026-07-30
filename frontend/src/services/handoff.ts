/**
 * Key-quota handoff: summarize on old key, continue on new key.
 */
import type { Env } from '../env';
import { GeminiGenerateAdapter } from '../adapters/gemini-generate';
import {
  HANDOFF_SYSTEM,
  buildHandoffUserPrompt,
  buildSuccessorUserPrompt,
  flattenMessagesForHandoff,
} from '../lib/handoff-prompt';
import { StickyKeyService, type StickyAcquireResult } from './sticky-key';
import type { OpenAIMessage } from '../adapters/gemini-generate';

export type HandoffResult = {
  handoffDoc: string;
  oldKeyId: string;
  newKey: StickyAcquireResult;
  successorUserText: string;
};

export class HandoffService {
  private readonly sticky: StickyKeyService;

  constructor(private readonly env: Env) {
    this.sticky = new StickyKeyService(env);
  }

  /**
   * Run summarizer on current key, rotate sticky binding, return texts for successor.
   */
  async runChatHandoff(opts: {
    sessionId: string;
    current: StickyAcquireResult;
    messages: OpenAIMessage[];
    originalUserText: string;
    summaryModel?: string;
  }): Promise<HandoffResult> {
    const model =
      opts.summaryModel ||
      this.env.NEW_API_DEFAULT_MODEL ||
      'gemini-3.1-flash-lite';

    const conv = flattenMessagesForHandoff(opts.messages);
    const adapter = new GeminiGenerateAdapter(opts.current.apiKey);
    const res = await adapter.chatCompletions({
      model,
      messages: [
        { role: 'system', content: HANDOFF_SYSTEM },
        { role: 'user', content: buildHandoffUserPrompt(conv) },
      ],
      stream: false,
    });
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      throw new Error(`handoff summary failed: ${res.status} ${t.slice(0, 200)}`);
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const handoffDoc =
      json.choices?.[0]?.message?.content?.trim() ||
      '(交接摘要生成失败，请仅根据用户输入继续)';

    // Count summary call on old key
    await this.sticky.incrUsage(opts.current.keyId, 1);

    const newKey = await this.sticky.rotateSessionKey(
      opts.sessionId,
      opts.current.keyId,
      'free',
    );

    return {
      handoffDoc,
      oldKeyId: opts.current.keyId,
      newKey,
      successorUserText: buildSuccessorUserPrompt(
        handoffDoc,
        opts.originalUserText,
      ),
    };
  }

  async runAgentHandoff(opts: {
    sessionId: string;
    current: StickyAcquireResult;
    contextText: string;
    originalUserText: string;
    summaryModel?: string;
  }): Promise<HandoffResult> {
    const fakeMessages: OpenAIMessage[] = [
      { role: 'user', content: opts.contextText },
    ];
    return this.runChatHandoff({
      sessionId: opts.sessionId,
      current: opts.current,
      messages: fakeMessages,
      originalUserText: opts.originalUserText,
      summaryModel: opts.summaryModel,
    });
  }
}

export function lastUserText(messages: OpenAIMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') {
      const c = messages[i].content;
      if (typeof c === 'string') return c;
      if (Array.isArray(c)) {
        return c
          .map((p) =>
            typeof p === 'object' && p && 'text' in p
              ? String((p as { text?: string }).text ?? '')
              : '',
          )
          .join('');
      }
    }
  }
  return '';
}
