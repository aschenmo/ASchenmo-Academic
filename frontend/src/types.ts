export type TaskStatus =
  | 'queued'
  | 'running'
  | 'waiting_approval'
  | 'succeeded'
  | 'failed'
  | 'cancelled';

export type TaskType =
  | 'deep_research'
  | 'agent_run'
  | 'archive_sandbox'
  | 'data_profile';

export type ArtifactKind = 'raw' | 'derived' | 'archive';

export type StorageStatus = 'pending' | 'available' | 'failed';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export type KeyTier = 'paid' | 'free';

export type KeyMeta = {
  keyId: string;
  secretRef: string;
  tier: KeyTier;
  priority: number;
};

export type AcquiredKey = {
  keyId: string;
  apiKey: string;
  tier: KeyTier;
};

export type SessionResolve = {
  previous_interaction_id?: string;
  environment_id?: string;
  agent: string;
  project_id: string;
};

export type ProviderRoute = {
  provider: string;
  apiKey: string;
  baseUrl: string;
  keyId?: string;
};
