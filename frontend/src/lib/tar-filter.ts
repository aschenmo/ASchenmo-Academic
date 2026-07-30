/**
 * Official Files API returns a full environment tar (often 50–200MB).
 * Workers only have ~128MB RAM — never buffer the whole archive.
 * We stream-scan and rebuild a small artifacts tar (png/pdf/workspace/…).
 */

export function normalizeTarPath(name: string): string {
  return name.replace(/^\.\/+/, '').replace(/\/+/g, '/');
}

export function isSystemSandboxPath(name: string): boolean {
  const p = normalizeTarPath(name).toLowerCase();
  if (!p || p === '.' || p.endsWith('/')) return true;
  if (
    /^(usr|lib|lib64|bin|sbin|opt|var|etc|boot|proc|sys|dev|run|media|mnt|root)(\/|$)/.test(
      p,
    )
  ) {
    return true;
  }
  if (p.includes('/site-packages/') || p.includes('/dist-packages/')) return true;
  if (p.includes('/__pycache__/') || p.endsWith('.pyc') || p.endsWith('.pyo'))
    return true;
  if (p.includes('/node_modules/') || p.includes('/mpl-data/')) return true;
  if (/\.(so|a|o|dll|dylib)(\.|$)/i.test(p)) return true;
  return false;
}

function isWorkExtension(lowerPath: string): boolean {
  return /\.(png|jpe?g|gif|webp|svg|pdf|html?|md|markdown|txt|csv|tsv|json|ipynb|py|r|rmd|xlsx?|docx?|pptx?|zip|log)$/i.test(
    lowerPath,
  );
}

export function isUserArtifactPath(name: string): boolean {
  const p = normalizeTarPath(name);
  const lower = p.toLowerCase();

  if (
    p.includes('/site-packages/') ||
    p.includes('/dist-packages/') ||
    p.includes('/mpl-data/') ||
    p.includes('/__pycache__/') ||
    p.includes('/node_modules/')
  ) {
    return false;
  }
  if (/\.(so|a|o|pyc|pyo|dll|dylib)$/i.test(lower)) return false;

  if (/(^|\/)workspace\//i.test(p)) return true;
  if (
    /^(outputs?|results?|artifacts?)\//i.test(p) ||
    /^home\/[^/]+\/(workspace|work|output|outputs|results|artifacts)\//i.test(p)
  ) {
    return true;
  }

  // Root-level agent outputs: journal_3d_surface.png, generate_plot.py, …
  if (!p.includes('/')) return isWorkExtension(lower);

  if (isSystemSandboxPath(name)) return false;
  const depth = p.split('/').filter(Boolean).length;
  if (depth <= 4 && isWorkExtension(lower)) return true;
  return false;
}

function readString(u8: Uint8Array, offset: number, length: number): string {
  let s = '';
  for (let i = 0; i < length; i++) {
    const c = u8[offset + i];
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s.trim();
}

function parseOctal(u8: Uint8Array, offset: number, length: number): number {
  const s = readString(u8, offset, length).replace(/\0/g, '').trim();
  if (!s) return 0;
  return parseInt(s, 8) || 0;
}

function isZeroBlock(block: Uint8Array): boolean {
  for (let i = 0; i < block.length; i++) {
    if (block[i] !== 0) return false;
  }
  return true;
}

function parseHeader(header: Uint8Array): {
  fullName: string;
  size: number;
  typeFlag: string;
} {
  const name = readString(header, 0, 100);
  const size = parseOctal(header, 124, 12);
  const typeFlag = String.fromCharCode(header[156] || 0);
  const magic = readString(header, 257, 6);
  let fullName = name;
  if (magic.startsWith('ustar')) {
    const prefix = readString(header, 345, 155);
    if (prefix) fullName = `${prefix}/${name}`.replace(/\/+/g, '/');
  }
  return { fullName, size, typeFlag };
}

function buildTar(
  entries: Array<{ header: Uint8Array; data: Uint8Array }>,
): ArrayBuffer {
  let total = 1024;
  for (const e of entries) total += e.header.length + e.data.length;
  const out = new Uint8Array(total);
  let o = 0;
  for (const e of entries) {
    out.set(e.header, o);
    o += e.header.length;
    out.set(e.data, o);
    o += e.data.length;
  }
  // two zero blocks already counted as 1024
  return out.buffer;
}

/** In-memory filter when the whole tar already fits (tests / small envs). */
export function filterTarToArtifacts(input: ArrayBuffer): {
  buffer: ArrayBuffer;
  kept: number;
  skipped: number;
  names: string[];
} {
  const src = new Uint8Array(input);
  const entries: Array<{ header: Uint8Array; data: Uint8Array }> = [];
  let offset = 0;
  let kept = 0;
  let skipped = 0;
  const names: string[] = [];
  const block = 512;

  while (offset + block <= src.length) {
    const header = src.subarray(offset, offset + block);
    if (isZeroBlock(header)) break;
    const { fullName, size, typeFlag } = parseHeader(header);
    offset += block;
    const padded = Math.ceil(size / block) * block;
    const data = src.subarray(offset, offset + padded);
    offset += padded;
    const isFile =
      typeFlag === '0' ||
      typeFlag === '\0' ||
      typeFlag === '' ||
      typeFlag === '7';
    if (isFile && isUserArtifactPath(fullName)) {
      entries.push({ header: header.slice(), data: data.slice() });
      kept += 1;
      names.push(fullName);
    } else {
      skipped += 1;
    }
  }
  return { buffer: buildTar(entries), kept, skipped, names };
}

/**
 * Bounded-memory stream extract.
 * - Header buffer ≤ 512
 * - Discard path: never hold more than DISCARD_CHUNK
 * - Keep path: allocate exactly file size (artifacts only, capped)
 */
export async function extractArtifactsFromTarStream(
  upstream: ReadableStream<Uint8Array>,
  opts?: { maxSingleFile?: number; maxTotalArtifacts?: number },
): Promise<{
  buffer: ArrayBuffer;
  kept: number;
  skipped: number;
  names: string[];
}> {
  const maxSingle = opts?.maxSingleFile ?? 25 * 1024 * 1024;
  const maxTotal = opts?.maxTotalArtifacts ?? 40 * 1024 * 1024;
  const DISCARD_CHUNK = 64 * 1024;

  const reader = upstream.getReader();
  /** Small carry buffer for headers / partial reads only */
  let carry = new Uint8Array(0);
  let streamDone = false;
  let kept = 0;
  let skipped = 0;
  let totalArt = 0;
  const names: string[] = [];
  const entries: Array<{ header: Uint8Array; data: Uint8Array }> = [];

  const readExact = async (n: number): Promise<Uint8Array | null> => {
    const out = new Uint8Array(n);
    let filled = 0;
    while (filled < n) {
      if (carry.length > 0) {
        const take = Math.min(carry.length, n - filled);
        out.set(carry.subarray(0, take), filled);
        carry = carry.length > take ? carry.slice(take) : new Uint8Array(0);
        filled += take;
        continue;
      }
      if (streamDone) return filled === n ? out : null;
      const { value, done } = await reader.read();
      if (done) {
        streamDone = true;
        if (filled === n) return out;
        return null;
      }
      if (value?.length) {
        const need = n - filled;
        if (value.length <= need) {
          out.set(value, filled);
          filled += value.length;
        } else {
          out.set(value.subarray(0, need), filled);
          filled += need;
          carry = value.slice(need);
        }
      }
    }
    return out;
  };

  const discardExact = async (n: number): Promise<boolean> => {
    let left = n;
    while (left > 0) {
      if (carry.length > 0) {
        const take = Math.min(carry.length, left);
        carry = carry.length > take ? carry.slice(take) : new Uint8Array(0);
        left -= take;
        continue;
      }
      if (streamDone) return false;
      const { value, done } = await reader.read();
      if (done) {
        streamDone = true;
        return left === 0;
      }
      if (!value?.length) continue;
      if (value.length <= left) {
        left -= value.length;
      } else {
        carry = value.slice(left);
        left = 0;
      }
      if (left > DISCARD_CHUNK * 32) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    return true;
  };

  try {
    while (true) {
      const header = await readExact(512);
      if (!header) break;
      if (isZeroBlock(header)) break;

      const { fullName, size, typeFlag } = parseHeader(header);
      // Guard absurd sizes (mis-aligned tar)
      if (size < 0 || size > 500 * 1024 * 1024) {
        skipped += 1;
        break;
      }
      const padded = Math.ceil(size / 512) * 512;
      const isFile =
        typeFlag === '0' ||
        typeFlag === '\0' ||
        typeFlag === '' ||
        typeFlag === '7';

      const want =
        isFile &&
        isUserArtifactPath(fullName) &&
        size > 0 &&
        size <= maxSingle &&
        totalArt + size <= maxTotal;

      if (want) {
        const data = await readExact(padded);
        if (!data) break;
        entries.push({ header, data });
        kept += 1;
        names.push(fullName);
        totalArt += size;
      } else {
        if (!(await discardExact(padded))) break;
        skipped += 1;
      }
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      /* ignore */
    }
    try {
      reader.releaseLock();
    } catch {
      /* ignore */
    }
  }

  return {
    buffer: buildTar(entries),
    kept,
    skipped,
    names,
  };
}
