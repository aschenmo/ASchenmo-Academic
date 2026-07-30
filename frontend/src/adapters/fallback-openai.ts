/**
 * OpenAI-compatible fallback providers (SiliconFlow, NVIDIA NIM, OpenRouter, …).
 */
import { UpstreamError, AppError } from '../lib/errors';
import type { OpenAIChatRequest } from './gemini-generate';

export class FallbackOpenAIAdapter {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string,
    private readonly provider: string,
  ) {}

  async chatCompletions(req: OpenAIChatRequest): Promise<Response> {
    const url = `${this.baseUrl.replace(/\/$/, '')}/chat/completions`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(req),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      if (res.status === 429) {
        throw new AppError('RATE_LIMITED', `${this.provider} rate limited`, {
          status: 429,
          details: { body: text.slice(0, 400) },
        });
      }
      throw new UpstreamError(`${this.provider} failed: ${res.status}`, {
        status: 502,
        details: { body: text.slice(0, 400) },
      });
    }

    // Stream: pipe through with SSE headers
    if (req.stream && res.body) {
      return new Response(res.body, {
        status: 200,
        headers: {
          'Content-Type':
            res.headers.get('Content-Type') ?? 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        },
      });
    }

    const data = await res.text();
    return new Response(data, {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
