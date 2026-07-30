export type Env = {
  DB: D1Database;
  ARTIFACTS: R2Bucket;
  KEY_POOL: KVNamespace;
  KEY_RATE_LIMITER: DurableObjectNamespace;
  TASK_WORKFLOW?: Workflow;

  GATEWAY_TOKEN: string;
  GEMINI_API_KEY_PAID_1?: string;
  GEMINI_API_KEY_PAID_2?: string;
  GEMINI_API_KEY_FREE_1?: string;
  GEMINI_API_KEY_FREE_2?: string;
  GEMINI_API_KEY_FREE_3?: string;
  GEMINI_API_KEY_FREE_4?: string;
  GEMINI_API_KEY_FREE_5?: string;
  GEMINI_API_KEY_FREE_6?: string;
  GEMINI_API_KEY_FREE_7?: string;
  GEMINI_API_KEY_FREE_8?: string;
  GEMINI_API_KEY_FREE_9?: string;
  GEMINI_API_KEY_FREE_10?: string;

  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_ACCOUNT_ID?: string;
  R2_BUCKET?: string;

  SILICONFLOW_API_KEY?: string;
  NVIDIA_API_KEY?: string;
  OPENROUTER_API_KEY?: string;

  /** OpenAI-compatible New API (e.g. https://llm.aschenmo.dpdns.org) */
  NEW_API_BASE_URL?: string;
  NEW_API_TOKEN?: string;
  NEW_API_DEFAULT_MODEL?: string;
  NEW_API_EMBEDDING_MODEL?: string;

  /**
   * Sticky key budget (RPD-style). Default 100 / handoff at 97.
   * Prefer same Gemini key per X-Session-Id; near limit → auto handoff.
   */
  KEY_DAILY_LIMIT?: string;
  KEY_HANDOFF_THRESHOLD?: string;
  /** Prefer sticky direct Gemini over New API for chat when keys exist */
  STICKY_CHAT_DIRECT?: string;

  ENVIRONMENT: 'dev' | 'staging' | 'production';
  VERSION?: string;
};

export type AppVariables = {
  requestId: string;
};
