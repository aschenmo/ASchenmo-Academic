import { apiJson } from './client';

export type ModelKind = 'chat' | 'agent' | 'embedding' | 'web';

export type CatalogModel = {
  id: string;
  object?: string;
  created?: number;
  owned_by?: string;
  kind: ModelKind;
  provider: string;
  label?: string;
  note?: string;
};

export type ModelsResponse = {
  object: string;
  data: CatalogModel[];
  meta?: {
    new_api?: boolean;
    new_api_base?: string | null;
    new_api_error?: string;
    default_chat?: string;
    default_agent?: string;
    default_embedding?: string;
    count?: number;
  };
};

/** Cherry-style: GET /v1/models from gateway (agents + New API). */
export async function listModels(): Promise<ModelsResponse> {
  return apiJson<ModelsResponse>('/v1/models', { method: 'GET', session: false });
}

export function kindLabel(kind: ModelKind): string {
  switch (kind) {
    case 'agent':
      return 'Agent 沙箱';
    case 'chat':
      return 'Chat';
    case 'web':
      return '联网/2.5';
    case 'embedding':
      return 'Embedding';
    default:
      return kind;
  }
}
