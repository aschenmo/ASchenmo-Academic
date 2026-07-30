import { apiJson } from './client';
import { getSession } from '../stores/session';

export type TaskType =
  | 'deep_research'
  | 'agent_run'
  | 'archive_sandbox'
  | 'data_profile';

export type TaskArtifact = {
  id: string;
  kind: string;
  filename: string;
  size_bytes: number | null;
};

export type Task = {
  task_id: string;
  type?: string;
  status: string;
  progress?: number;
  message?: string | null;
  interaction_id?: string | null;
  environment_id?: string | null;
  error?: unknown;
  result?: {
    output_text?: string;
    artifact_ids?: string[];
    environment_id?: string | null;
    upstream_status?: string;
  } | null;
  artifact_ids?: string[];
  artifacts?: TaskArtifact[];
  created_at?: string;
  updated_at?: string;
};

export async function createTask(input: {
  type: TaskType;
  prompt: string;
  agent?: string;
  extra?: Record<string, unknown>;
}): Promise<{ task_id: string; status: string }> {
  const session = getSession();
  return apiJson('/api/v1/tasks', {
    method: 'POST',
    body: {
      project_id: session.projectId,
      type: input.type,
      input: {
        prompt: input.prompt,
        agent: input.agent ?? session.agent,
        session_id: session.sessionId,
        ...input.extra,
      },
    },
  });
}

export async function getTask(taskId: string): Promise<Task> {
  return apiJson(`/api/v1/tasks/${taskId}`, { method: 'GET' });
}

export async function cancelTask(taskId: string): Promise<Task> {
  return apiJson(`/api/v1/tasks/${taskId}/cancel`, {
    method: 'POST',
    body: {},
  });
}
