/**
 * OpenAI chat/completions → Gemini generateContent (stateless).
 */
import { UpstreamError, AppError } from '../lib/errors';

const DEFAULT_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export type OpenAIMessage = {
  role: string;
  content: string | Array<{ type?: string; text?: string }>;
};

export type OpenAIChatRequest = {
  model: string;
  messages: OpenAIMessage[];
  stream?: boolean;
  temperature?: number;
  max_tokens?: number;
  top_p?: number;
};

function messageText(content: OpenAIMessage['content']): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => (typeof p === 'object' && p && 'text' in p ? p.text ?? '' : ''))
      .join('');
  }
  return '';
}

export function openAiToGeminiContents(messages: OpenAIMessage[]): {
  systemInstruction?: { parts: Array<{ text: string }> };
  contents: Array<{ role: string; parts: Array<{ text: string }> }>;
} {
  let systemText = '';
  const contents: Array<{ role: string; parts: Array<{ text: string }> }> = [];

  for (const m of messages) {
    const text = messageText(m.content);
    if (m.role === 'system') {
      systemText += (systemText ? '\n' : '') + text;
      continue;
    }
    const role = m.role === 'assistant' ? 'model' : 'user';
    contents.push({ role, parts: [{ text }] });
  }

  return {
    systemInstruction: systemText
      ? { parts: [{ text: systemText }] }
      : undefined,
    contents,
  };
}

export class GeminiGenerateAdapter {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string = DEFAULT_BASE,
  ) {}

  async chatCompletions(req: OpenAIChatRequest): Promise<Response> {
    const model =
      !req.model || req.model.startsWith('gpt-') || req.model === 'default'
        ? 'gemini-2.5-flash'
        : req.model === 'gemini-2.0-flash'
          ? 'gemini-2.5-flash'
          : req.model;
    const { systemInstruction, contents } = openAiToGeminiContents(
      req.messages ?? [],
    );

    if (!contents.length) {
      throw new AppError('VALIDATION_ERROR', 'messages required');
    }

    const body: Record<string, unknown> = {
      contents,
      generationConfig: {
        ...(req.temperature != null ? { temperature: req.temperature } : {}),
        ...(req.top_p != null ? { topP: req.top_p } : {}),
        ...(req.max_tokens != null ? { maxOutputTokens: req.max_tokens } : {}),
      },
    };
    if (systemInstruction) {
      body.systemInstruction = systemInstruction;
    }

    if (req.stream) {
      return this.streamChat(model, body, req);
    }

    const url = `${this.baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': this.apiKey,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errBody = await res.text();
      if (res.status === 429) {
        throw new AppError('RATE_LIMITED', 'generateContent rate limited', {
          status: 429,
          details: { body: errBody.slice(0, 500) },
          retryAfter: 60,
        });
      }
      throw new UpstreamError(`generateContent failed: ${res.status}`, {
        status: 502,
        details: { body: errBody.slice(0, 500) },
      });
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
        finishReason?: string;
      }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      };
    };

    const text =
      data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ??
      '';

    const openai = {
      id: `chatcmpl-${crypto.randomUUID()}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: text },
          finish_reason: 'stop',
        },
      ],
      usage: {
        prompt_tokens: data.usageMetadata?.promptTokenCount ?? 0,
        completion_tokens: data.usageMetadata?.candidatesTokenCount ?? 0,
        total_tokens: data.usageMetadata?.totalTokenCount ?? 0,
      },
    };

    return new Response(JSON.stringify(openai), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  private async streamChat(
    model: string,
    body: Record<string, unknown>,
    _req: OpenAIChatRequest,
  ): Promise<Response> {
    const url = `${this.baseUrl}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': this.apiKey,
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok || !res.body) {
      const errBody = await res.text().catch(() => '');
      if (res.status === 429) {
        throw new AppError('RATE_LIMITED', 'generateContent stream rate limited', {
          status: 429,
          details: { body: errBody.slice(0, 500) },
        });
      }
      throw new UpstreamError(`streamGenerateContent failed: ${res.status}`, {
        details: { body: errBody.slice(0, 500) },
      });
    }

    const id = `chatcmpl-${crypto.randomUUID()}`;
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();

    const stream = new ReadableStream({
      async start(controller) {
        const reader = res.body!.getReader();
        let buffer = '';
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const parts = buffer.split('\n');
            buffer = parts.pop() ?? '';
            for (const line of parts) {
              const trimmed = line.trim();
              if (!trimmed.startsWith('data:')) continue;
              const raw = trimmed.slice(5).trim();
              if (!raw || raw === '[DONE]') continue;
              try {
                const json = JSON.parse(raw) as {
                  candidates?: Array<{
                    content?: { parts?: Array<{ text?: string }> };
                  }>;
                };
                const delta =
                  json.candidates?.[0]?.content?.parts
                    ?.map((p) => p.text ?? '')
                    .join('') ?? '';
                if (!delta) continue;
                const chunk = {
                  id,
                  object: 'chat.completion.chunk',
                  created: Math.floor(Date.now() / 1000),
                  model,
                  choices: [
                    {
                      index: 0,
                      delta: { content: delta },
                      finish_reason: null,
                    },
                  ],
                };
                controller.enqueue(
                  encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`),
                );
              } catch {
                // skip malformed
              }
            }
          }
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                id,
                object: 'chat.completion.chunk',
                created: Math.floor(Date.now() / 1000),
                model,
                choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
              })}\n\n`,
            ),
          );
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        } catch (e) {
          controller.error(e);
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  }
}
