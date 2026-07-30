import type { Env } from '../env';
import type { ProviderRoute } from '../types';
import { KeyPool } from './key-pool';
import { NoHealthyProviderError } from '../lib/errors';

/**
 * Route priority (ADR-001 + contract 03 §11):
 * 1. Interactions / stateful → Gemini paid keys only
 * 2. Chat completions:
 *    a. New API (llm.aschenmo…) when configured — multi-key pool lives there
 *    b. Gemini free pool (direct generateContent)
 *    c. SiliconFlow / NVIDIA / OpenRouter
 * 3. Embeddings → New API only (OpenAI-compatible /v1/embeddings)
 * 4. all dead → 503
 */
export class ProviderRouter {
  private readonly keyPool: KeyPool;

  constructor(private readonly env: Env) {
    this.keyPool = new KeyPool(env);
  }

  getKeyPool(): KeyPool {
    return this.keyPool;
  }

  /** True when New API base + token are present. */
  hasNewApi(): boolean {
    return Boolean(
      this.env.NEW_API_BASE_URL?.trim() && this.env.NEW_API_TOKEN?.trim(),
    );
  }

  newApiRoute(): ProviderRoute | null {
    if (!this.hasNewApi()) return null;
    const base = this.env.NEW_API_BASE_URL!.replace(/\/$/, '');
    // Accept either https://host or https://host/v1
    const baseUrl = base.endsWith('/v1') ? base : `${base}/v1`;
    return {
      provider: 'new-api',
      apiKey: this.env.NEW_API_TOKEN!.trim(),
      baseUrl,
    };
  }

  async forInteractions(): Promise<ProviderRoute & { keyId: string }> {
    const key = await this.keyPool.acquire({ prefer: 'paid', rpmLimit: 20 });
    return {
      provider: 'gemini',
      apiKey: key.apiKey,
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      keyId: key.keyId,
    };
  }

  async forChatCompletions(): Promise<ProviderRoute> {
    // Prefer New API gateway (multi Gemini keys + OpenAI-compatible)
    const newApi = this.newApiRoute();
    if (newApi) return newApi;

    // Direct Gemini free-first
    try {
      const key = await this.keyPool.acquire({ prefer: 'free', rpmLimit: 15 });
      return {
        provider: 'gemini',
        apiKey: key.apiKey,
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        keyId: key.keyId,
      };
    } catch (e) {
      if (!(e instanceof NoHealthyProviderError)) throw e;
    }

    if (this.env.SILICONFLOW_API_KEY) {
      return {
        provider: 'siliconflow',
        apiKey: this.env.SILICONFLOW_API_KEY,
        baseUrl: 'https://api.siliconflow.cn/v1',
      };
    }
    if (this.env.NVIDIA_API_KEY) {
      return {
        provider: 'nvidia',
        apiKey: this.env.NVIDIA_API_KEY,
        baseUrl: 'https://integrate.api.nvidia.com/v1',
      };
    }
    if (this.env.OPENROUTER_API_KEY) {
      return {
        provider: 'openrouter',
        apiKey: this.env.OPENROUTER_API_KEY,
        baseUrl: 'https://openrouter.ai/api/v1',
      };
    }

    throw new NoHealthyProviderError(
      'No New API, Gemini keys, or fallback providers configured',
    );
  }

  async forEmbeddings(): Promise<ProviderRoute> {
    const newApi = this.newApiRoute();
    if (newApi) return newApi;

    // Some Gemini keys support embeddings via OpenAI-compat proxies only.
    // Without New API we surface a clear error.
    throw new NoHealthyProviderError(
      'Embeddings require NEW_API_BASE_URL + NEW_API_TOKEN (OpenAI-compatible)',
    );
  }

  defaultChatModel(provider: string): string {
    if (provider === 'new-api') {
      // Free-tier high RPD chat: Gemini 3.1 Flash Lite
      return (
        this.env.NEW_API_DEFAULT_MODEL?.trim() || 'gemini-3.1-flash-lite'
      );
    }
    if (provider === 'siliconflow') return 'Qwen/Qwen3-8B';
    if (provider === 'nvidia') return 'deepseek-ai/deepseek-v3.2';
    if (provider === 'openrouter') {
      return 'qwen/qwen3-next-80b-a3b-instruct:free';
    }
    return 'gemini-3.1-flash-lite';
  }

  defaultEmbeddingModel(): string {
    // Gemini Embedding 2 — RPM 100 / TPM 30K / RPD 1K per free key
    return (
      this.env.NEW_API_EMBEDDING_MODEL?.trim() || 'gemini-embedding-2'
    );
  }
}
