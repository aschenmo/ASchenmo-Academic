/**
 * Local five-folder research workspace (product layer).
 * Files live in browser/Tauri localStorage for MVP — not R2.
 * Paths: papers | code | data | figures | manuscript
 */
import { load, save } from './storage';

export const WORKSPACE_DIRS = [
  'papers',
  'code',
  'data',
  'figures',
  'manuscript',
] as const;

export type WorkspaceDir = (typeof WORKSPACE_DIRS)[number];

export type WorkspaceFile = {
  id: string;
  dir: WorkspaceDir;
  name: string;
  /** text content (md/csv/code) or empty for binary stubs */
  content: string;
  mime: string;
  /** optional link to gateway artifact */
  artifactId?: string;
  source?: string;
  updatedAt: string;
  createdAt: string;
};

export type WorkspaceState = {
  projectId: string;
  files: WorkspaceFile[];
};

const DIR_META: Record<
  WorkspaceDir,
  { label: string; icon: string; hint: string }
> = {
  papers: {
    label: '论文 / 文献',
    icon: 'bi-journal-text',
    hint: 'Deep Research 报告、笔记、参考文献',
  },
  code: {
    label: '代码',
    icon: 'bi-code-slash',
    hint: '分析脚本、可复现实验代码',
  },
  data: {
    label: '数据',
    icon: 'bi-table',
    hint: 'CSV/清洗结果/沙箱归档说明',
  },
  figures: {
    label: '科研绘图',
    icon: 'bi-bar-chart-line',
    hint: '图注、出图说明、导出图索引',
  },
  manuscript: {
    label: '论文排版',
    icon: 'bi-file-earmark-richtext',
    hint: '手稿段落、方法学草稿、图注文案',
  },
};

export function dirMeta(dir: WorkspaceDir) {
  return DIR_META[dir];
}

function key(projectId: string) {
  return `workspace:${projectId}`;
}

export function loadWorkspace(projectId: string): WorkspaceState {
  const s = load<WorkspaceState>(key(projectId), {
    projectId,
    files: [],
  });
  s.projectId = projectId;
  if (!Array.isArray(s.files)) s.files = [];
  return s;
}

function persist(state: WorkspaceState) {
  save(key(state.projectId), state);
}

export function listFiles(
  projectId: string,
  dir?: WorkspaceDir,
): WorkspaceFile[] {
  const s = loadWorkspace(projectId);
  const files = dir ? s.files.filter((f) => f.dir === dir) : s.files;
  return files.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getFile(
  projectId: string,
  fileId: string,
): WorkspaceFile | null {
  return loadWorkspace(projectId).files.find((f) => f.id === fileId) ?? null;
}

export function upsertFile(
  projectId: string,
  input: {
    id?: string;
    dir: WorkspaceDir;
    name: string;
    content: string;
    mime?: string;
    artifactId?: string;
    source?: string;
  },
): WorkspaceFile {
  const s = loadWorkspace(projectId);
  const now = new Date().toISOString();
  const existing = input.id
    ? s.files.find((f) => f.id === input.id)
    : undefined;

  if (existing) {
    existing.name = input.name;
    existing.dir = input.dir;
    existing.content = input.content;
    existing.mime = input.mime ?? existing.mime;
    if (input.artifactId) existing.artifactId = input.artifactId;
    if (input.source) existing.source = input.source;
    existing.updatedAt = now;
    persist(s);
    return existing;
  }

  const file: WorkspaceFile = {
    id: crypto.randomUUID(),
    dir: input.dir,
    name: input.name,
    content: input.content,
    mime: input.mime ?? 'text/markdown',
    artifactId: input.artifactId,
    source: input.source,
    createdAt: now,
    updatedAt: now,
  };
  s.files = [file, ...s.files].slice(0, 200);
  persist(s);
  return file;
}

export function deleteFile(projectId: string, fileId: string): void {
  const s = loadWorkspace(projectId);
  s.files = s.files.filter((f) => f.id !== fileId);
  persist(s);
}

export function importTextToWorkspace(
  projectId: string,
  dir: WorkspaceDir,
  name: string,
  content: string,
  meta?: { artifactId?: string; source?: string },
): WorkspaceFile {
  return upsertFile(projectId, {
    dir,
    name,
    content,
    mime: name.endsWith('.csv')
      ? 'text/csv'
      : name.endsWith('.py')
        ? 'text/x-python'
        : 'text/markdown',
    artifactId: meta?.artifactId,
    source: meta?.source,
  });
}

export function countsByDir(
  projectId: string,
): Record<WorkspaceDir, number> {
  const s = loadWorkspace(projectId);
  const out = Object.fromEntries(
    WORKSPACE_DIRS.map((d) => [d, 0]),
  ) as Record<WorkspaceDir, number>;
  for (const f of s.files) {
    if (out[f.dir] != null) out[f.dir] += 1;
  }
  return out;
}
