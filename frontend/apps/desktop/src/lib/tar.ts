/**
 * Minimal USTAR / classic tar reader (browser).
 * Auto gunzips when payload starts with gzip magic (1f 8b).
 */

export type TarEntry = {
  name: string;
  size: number;
  type: 'file' | 'dir' | 'other';
  data: Uint8Array;
};

function readString(view: DataView, offset: number, length: number): string {
  let s = '';
  for (let i = 0; i < length; i++) {
    const c = view.getUint8(offset + i);
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s.trim();
}

function parseOctal(view: DataView, offset: number, length: number): number {
  const s = readString(view, offset, length).replace(/\0/g, '').trim();
  if (!s) return 0;
  return parseInt(s, 8) || 0;
}

function isGzip(buf: ArrayBuffer): boolean {
  const u8 = new Uint8Array(buf);
  return u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b;
}

/** Detect gzip and inflate via DecompressionStream when available. */
export async function ensureTarBuffer(buf: ArrayBuffer): Promise<ArrayBuffer> {
  if (!isGzip(buf)) return buf;
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(
      '快照是 gzip，当前浏览器不支持 DecompressionStream。请用「下载 tar」后本地 gunzip/tar -xf。',
    );
  }
  const ds = new DecompressionStream('gzip');
  const stream = new Blob([buf]).stream().pipeThrough(ds);
  return new Response(stream).arrayBuffer();
}

function parseTarBytes(data: Uint8Array): TarEntry[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const entries: TarEntry[] = [];
  let offset = 0;
  const block = 512;

  while (offset + block <= data.length) {
    let allZero = true;
    for (let i = 0; i < block; i++) {
      if (data[offset + i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    const name = readString(view, offset, 100);
    const size = parseOctal(view, offset + 124, 12);
    const typeFlag = String.fromCharCode(data[offset + 156] || 0);
    const magic = readString(view, offset + 257, 6);
    let fullName = name;
    if (magic.startsWith('ustar')) {
      const prefix = readString(view, offset + 345, 155);
      if (prefix) fullName = `${prefix}/${name}`.replace(/\/+/g, '/');
    }

    offset += block;
    const content = data.slice(offset, offset + size);
    const padded = Math.ceil(size / block) * block;
    offset += padded;

    if (!fullName) continue;
    const type: TarEntry['type'] =
      typeFlag === '5' || fullName.endsWith('/')
        ? 'dir'
        : typeFlag === '0' || typeFlag === '\0' || typeFlag === ''
          ? 'file'
          : 'other';

    if (type === 'dir') {
      entries.push({
        name: fullName.endsWith('/') ? fullName : `${fullName}/`,
        size: 0,
        type: 'dir',
        data: new Uint8Array(0),
      });
    } else if (type === 'file') {
      entries.push({
        name: fullName,
        size,
        type: 'file',
        data: content,
      });
    }
  }

  return entries;
}

/** Sync parse for plain tar only (throws if gzip). Prefer parseTarAsync. */
export function parseTar(buf: ArrayBuffer): TarEntry[] {
  if (isGzip(buf)) {
    throw new Error('快照是 gzip，请使用 parseTarAsync');
  }
  return parseTarBytes(new Uint8Array(buf));
}

export async function parseTarAsync(buf: ArrayBuffer): Promise<TarEntry[]> {
  const plain = await ensureTarBuffer(buf);
  return parseTarBytes(new Uint8Array(plain));
}

export function isTextPath(name: string): boolean {
  return /\.(txt|md|markdown|json|js|ts|tsx|jsx|py|rs|go|java|c|cpp|h|css|html|xml|yml|yaml|toml|ini|cfg|sh|bash|zsh|csv|log|env|gitignore|dockerignore|lock|sql|r|R|ipynb)$/i.test(
    name,
  ) || /(^|\/)(Dockerfile|Makefile|README|LICENSE|AGENTS\.md|SKILL\.md)$/i.test(name);
}

export function isImagePath(name: string): boolean {
  return /\.(png|jpe?g|gif|webp|svg|bmp|ico)$/i.test(name);
}

/** Normalize tar path for matching (strip leading ./). */
export function normalizeTarPath(name: string): string {
  return name.replace(/^\.\/+/, '').replace(/\/+/g, '/');
}

/**
 * Official env snapshot is a full Linux rootfs-ish tree (usr/local, python
 * dist-packages, …). Canvas should default to agent work products only.
 */
export function isSystemSandboxPath(name: string): boolean {
  const p = normalizeTarPath(name).toLowerCase();
  if (!p || p.endsWith('/')) return true;
  // Python / OS install trees (Excluding tmp so sandbox artifacts in /tmp/ pass through)
  if (
    /^(usr|lib|lib64|bin|sbin|opt|var|etc|boot|proc|sys|dev|run|media|mnt|root|home\/[^/]+\/\.)(\/|$)/.test(
      p,
    )
  ) {
    return true;
  }
  if (p.includes('/site-packages/') || p.includes('/dist-packages/')) return true;
  if (p.includes('/__pycache__/') || p.endsWith('.pyc') || p.endsWith('.pyo'))
    return true;
  if (p.includes('/node_modules/')) return true;
  if (/\.(so|a|o|dll|dylib)(\.|$)/i.test(p)) return true;
  // shared data / docs from packages
  if (/^usr\/(share|include|libexec)\//.test(p)) return true;
  if (/^usr\/local\/(lib|bin|share|include)\//.test(p)) return true;
  return false;
}

/**
 * Agent-facing artifacts: workspace, cwd outputs, home work dirs — not OS image.
 */
export function isUserArtifactPath(name: string): boolean {
  if (isSystemSandboxPath(name)) return false;
  const p = normalizeTarPath(name);
  const lower = p.toLowerCase();

  // Explicit work areas
  if (
    /^(workspace|home\/[^/]+\/(workspace|work|output|outputs|results|artifacts)|outputs?|results?|artifacts?|tmp|tmp\/work)\//i.test(
      p,
    ) ||
    /^(workspace|outputs?|results?|artifacts?|tmp)\/?$/i.test(p)
  ) {
    return true;
  }

  // Files sitting at sandbox root (common agent cwd)
  if (!p.includes('/')) {
    return isLikelyWorkFile(lower);
  }

  // Shallow paths (1–2 levels) with work-like extensions / names
  const depth = p.split('/').filter(Boolean).length;
  if (depth <= 3 && isLikelyWorkFile(lower)) return true;

  // Anything under a folder named workspace anywhere
  if (/(^|\/)workspace\//i.test(p) && isLikelyWorkFile(lower)) return true;

  return false;
}

function isLikelyWorkFile(lowerPath: string): boolean {
  if (
    /\.(png|jpe?g|gif|webp|svg|pdf|html?|md|markdown|txt|csv|tsv|json|ipynb|py|r|rmd|ipynb|xlsx?|docx?|pptx?|zip|tar|gz|mp4|webm|wav|mp3|log)$/i.test(
      lowerPath,
    )
  ) {
    return true;
  }
  // scripts / notebooks without deep package noise
  if (/(^|\/)(readme|license|makefile|dockerfile|requirements\.txt|pyproject\.toml|setup\.py)$/i.test(lowerPath)) {
    return true;
  }
  return false;
}

/** Short label for canvas list (hide long system prefixes). */
export function displayTarName(name: string): string {
  const p = normalizeTarPath(name);
  if (/(^|\/)workspace\//i.test(p)) {
    const idx = p.toLowerCase().lastIndexOf('workspace/');
    return p.slice(idx);
  }
  if (!p.includes('/')) return p;
  // keep last 2 segments for shallow paths
  const parts = p.split('/');
  if (parts.length <= 2) return p;
  return `…/${parts.slice(-2).join('/')}`;
}

/** Prefer preview order: images → html → md → other artifacts. */
export function pickDefaultArtifact(files: TarEntry[]): TarEntry | null {
  const arts = files.filter((f) => f.type === 'file' && isUserArtifactPath(f.name));
  const pool = arts.length ? arts : files.filter((f) => f.type === 'file');
  return (
    pool.find((f) => isImagePath(f.name)) ??
    pool.find((f) => /\.html?$/i.test(f.name)) ??
    pool.find((f) => /\.md$/i.test(f.name)) ??
    pool.find((f) => /\.py$/i.test(f.name) && isUserArtifactPath(f.name)) ??
    pool[0] ??
    null
  );
}

export function sortArtifacts(a: TarEntry, b: TarEntry): number {
  const score = (e: TarEntry) => {
    const p = normalizeTarPath(e.name).toLowerCase();
    let s = 0;
    if (isUserArtifactPath(e.name)) s += 100;
    if (/(^|\/)workspace\//.test(p)) s += 50;
    if (isImagePath(e.name)) s += 30;
    if (/\.html?$/.test(p)) s += 20;
    if (/\.md$/.test(p)) s += 10;
    if (isSystemSandboxPath(e.name)) s -= 1000;
    return s;
  };
  const d = score(b) - score(a);
  if (d !== 0) return d;
  return normalizeTarPath(a.name).localeCompare(normalizeTarPath(b.name));
}

export function decodeText(data: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(data);
  } catch {
    return Array.from(data)
      .map((b) => String.fromCharCode(b))
      .join('');
  }
}

export function downloadBytes(data: Uint8Array, filename: string, mime: string) {
  const blob = new Blob([data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer], {
    type: mime,
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
