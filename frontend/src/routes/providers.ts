import { Hono } from 'hono';
import type { Env, AppVariables } from '../env';
import { ProviderRouter } from '../services/provider-router';
import { MODEL_CHAINS, defaultModel } from '../lib/model-policy';

const providers = new Hono<{ Bindings: Env; Variables: AppVariables }>();

/** GET /v1/providers — desktop settings / diagnostics */
providers.get('/', async (c) => {
  const router = new ProviderRouter(c.env);
  return c.json({
    chat: {
      new_api: router.hasNewApi(),
      new_api_base: c.env.NEW_API_BASE_URL
        ? c.env.NEW_API_BASE_URL.replace(/\/$/, '')
        : null,
      default_model: router.hasNewApi()
        ? router.defaultChatModel('new-api')
        : router.defaultChatModel('gemini'),
      /** Free-tier chat: 3.1 Flash Lite RPM15 RPD500; auto-fallback on 429/503 */
      chain: MODEL_CHAINS.chat,
      quota_note: 'Gemini 3.1 Flash Lite ~ RPM 15 / TPM 250K / RPD 500 per free key',
    },
    web: {
      default_model: defaultModel('web'),
      chain: MODEL_CHAINS.web,
      quota_note: 'Gemini 2.5 Flash / Lite ~ RPM 5 / TPM 250K / RPD 20 per free key',
    },
    embeddings: {
      available: router.hasNewApi(),
      default_model: router.defaultEmbeddingModel(),
      chain: MODEL_CHAINS.embedding,
      quota_note: 'Gemini Embedding 2 ~ RPM 100 / TPM 30K / RPD 1K per free key',
    },
    interactions: {
      provider: 'gemini-managed-agents',
      note: 'Always Gemini Interactions sandbox (not New API chat). Key pool = New API multi-channel for A-line only.',
    },
    rate_limit_policy: {
      key_rotation: 'New API multi-channel polling across free keys',
      model_fallback:
        'Gateway retries next model in role chain on 429/503/high-demand/no-channel',
    },
  });
});

export default providers;
