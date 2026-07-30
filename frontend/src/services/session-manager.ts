import type { Env } from '../env';
import type { SessionResolve } from '../types';
import { AppError } from '../lib/errors';
import { uuid, sessionExpiresAt, nowIso } from '../lib/ids';
import { AGENT_ANTIGRAVITY } from '../adapters/gemini-interactions';

export class SessionManager {
  constructor(private readonly env: Env) {}

  async create(
    projectId: string,
    agent: string = AGENT_ANTIGRAVITY,
  ): Promise<{
    session_id: string;
    project_id: string;
    agent: string;
    expires_at: string;
  }> {
    await this.ensureProject(projectId);
    const sessionId = uuid();
    const expiresAt = sessionExpiresAt(6);
    await this.env.DB.prepare(
      `INSERT INTO sessions (session_id, project_id, agent, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
      .bind(sessionId, projectId, agent, expiresAt, nowIso())
      .run();

    return {
      session_id: sessionId,
      project_id: projectId,
      agent,
      expires_at: expiresAt,
    };
  }

  async resolve(sessionId: string): Promise<SessionResolve> {
    const row = await this.env.DB.prepare(
      `SELECT session_id, project_id, latest_interaction_id, environment_id, agent, expires_at
       FROM sessions WHERE session_id = ?`,
    )
      .bind(sessionId)
      .first<{
        session_id: string;
        project_id: string;
        latest_interaction_id: string | null;
        environment_id: string | null;
        agent: string;
        expires_at: string;
      }>();

    if (!row) {
      throw new AppError('NOT_FOUND', `Session not found: ${sessionId}`);
    }
    if (new Date(row.expires_at).getTime() < Date.now()) {
      throw new AppError('VALIDATION_ERROR', 'Session expired', {
        details: { session_id: sessionId, expires_at: row.expires_at },
      });
    }

    return {
      previous_interaction_id: row.latest_interaction_id ?? undefined,
      environment_id: row.environment_id ?? undefined,
      agent: row.agent,
      project_id: row.project_id,
    };
  }

  async touch(
    sessionId: string,
    update: { interaction_id?: string; environment_id?: string },
  ): Promise<void> {
    const parts: string[] = [];
    const binds: string[] = [];
    if (update.interaction_id) {
      parts.push('latest_interaction_id = ?');
      binds.push(update.interaction_id);
    }
    if (update.environment_id) {
      parts.push('environment_id = ?');
      binds.push(update.environment_id);
    }
    if (parts.length === 0) return;
    // extend expiry on activity
    parts.push('expires_at = ?');
    binds.push(sessionExpiresAt(6));
    binds.push(sessionId);
    await this.env.DB.prepare(
      `UPDATE sessions SET ${parts.join(', ')} WHERE session_id = ?`,
    )
      .bind(...binds)
      .run();
  }

  /**
   * Ensure session exists (auto-create under default project if missing).
   */
  async ensure(
    sessionId: string | undefined,
    projectId?: string,
    agent?: string,
  ): Promise<string> {
    if (sessionId) {
      const exists = await this.env.DB.prepare(
        `SELECT session_id FROM sessions WHERE session_id = ?`,
      )
        .bind(sessionId)
        .first();
      if (exists) return sessionId;
    }
    const pid = projectId ?? 'proj_default';
    const created = await this.create(pid, agent ?? AGENT_ANTIGRAVITY);
    // If client provided a session id that didn't exist, prefer client id
    if (sessionId && sessionId !== created.session_id) {
      await this.env.DB.prepare(
        `UPDATE sessions SET session_id = ? WHERE session_id = ?`,
      )
        .bind(sessionId, created.session_id)
        .run()
        .catch(async () => {
          // recreate with fixed id
          await this.env.DB.prepare(
            `DELETE FROM sessions WHERE session_id = ?`,
          )
            .bind(created.session_id)
            .run();
          await this.env.DB.prepare(
            `INSERT INTO sessions (session_id, project_id, agent, expires_at, created_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
            .bind(
              sessionId,
              pid,
              agent ?? AGENT_ANTIGRAVITY,
              sessionExpiresAt(6),
              nowIso(),
            )
            .run();
        });
      return sessionId;
    }
    return created.session_id;
  }

  async get(sessionId: string) {
    const row = await this.env.DB.prepare(
      `SELECT * FROM sessions WHERE session_id = ?`,
    )
      .bind(sessionId)
      .first();
    if (!row) throw new AppError('NOT_FOUND', `Session not found: ${sessionId}`);
    return row;
  }

  async softDelete(sessionId: string): Promise<void> {
    await this.env.DB.prepare(
      `UPDATE sessions SET expires_at = ? WHERE session_id = ?`,
    )
      .bind(nowIso(), sessionId)
      .run();
  }

  private async ensureProject(projectId: string): Promise<void> {
    const existing = await this.env.DB.prepare(
      `SELECT id FROM projects WHERE id = ?`,
    )
      .bind(projectId)
      .first();
    if (existing) return;
    await this.env.DB.prepare(
      `INSERT INTO projects (id, tenant_id, name, created_at)
       VALUES (?, 'default', ?, ?)`,
    )
      .bind(projectId, projectId === 'proj_default' ? 'Default' : projectId, nowIso())
      .run();
  }
}
