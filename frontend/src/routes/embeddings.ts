import { Hono } from 'hono';
import type { Env, AppVariables } from '../env';
import { ProviderRouter } from '../services/provider-router';
import { AppError, UpstreamError } from '../lib/errors';
import {
  defaultModel,
  isRetryableUpstreamBody,
  isRetryableUpstreamStatus,
  modelRetryChain,
} from '../lib/model-policy';

const embeddings = new Hono<{ Bindings: Env; Variables: AppVariables }>();

/**
 * OpenAI-compatible embeddings → New API.
 * Default: gemini-embedding-2 (RPM 100 / TPM 30K / RPD 1K per free key).
 * On 429/503 / no channel, walk embedding model chain.
 */
embeddings.post('/', async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    model?: string;
    input?: string | string[];
    encoding_format?: string;
    dimensions?: number;
  } | null;

  if (
    !body ||
    body.input === undefined ||
    (typeof body.input !== 'string' && !Array.isArray(body.input))
  ) {
    throw new AppError('VALIDATION_ERROR', 'input (string | string[]) required');
  }

  const router = new ProviderRouter(c.env);
  let route;
  try {
    route = await router.forEmbeddings();
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError(
      'TASK_NO_HEALTHY_PROVIDER',
      'Embeddings require NEW_API_BASE_URL + NEW_API_TOKEN',
      { status: 503 },
    );
  }

  const chain = modelRetryChain(
    body.model || router.defaultEmbeddingModel() || defaultModel('embedding'),
    'embedding',
  );
  const attempts: Array<{ model: string; status: number; error: string }> = [];

  for (const model of chain) {
    const url = `${route.baseUrl.replace(/\/$/, '')}/embeddings`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${route.apiKey}`,
      },
      body: JSON.stringify({
        model,
        input: body.input,
        encoding_format: body.encoding_format,
        dimensions: body.dimensions,
      }),
    });

    if (res.ok) {
      const data = await res.text();
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'X-Provider': route.provider,
          'X-Model': model,
          'X-Model-Role': 'embedding',
        },
      });
    }

    const text = await res.text().catch(() => '');
    attempts.push({
      model,
      status: res.status,
      error: text.slice(0, 240),
    });

    if (
      isRetryableUpstreamStatus(res.status) ||
      isRetryableUpstreamBody(text)
    ) {
      continue;
    }

    throw new UpstreamError(`embeddings failed: ${res.status}`, {
      status: res.status >= 500 ? 502 : res.status,
      details: { body: text.slice(0, 400), provider: route.provider, model },
    });
  }

  throw new AppError('UPSTREAM_ERROR', 'All embedding models failed', {
    status: 503,
    details: { chain, attempts },
  });
});

export default embeddings;
