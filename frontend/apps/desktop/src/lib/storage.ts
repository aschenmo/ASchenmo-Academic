/** Browser / Tauri webview storage. Never store Gemini keys here. */

const PREFIX = 'agw:';

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw == null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * D6 修复：localStorage 约 5MB 配额，写满后 setItem 会抛 QuotaExceededError
 * 并炸穿 React 组件树。此处兜底：先按"最大优先"清理旧会话线程（chat_thread:*），
 * 再重试一次；仍失败则静默放弃（数据宁可丢，UI 不能崩）。
 */
function pruneLargestChatThreads(protectKey?: string): void {
  const threads: { key: string; size: number }[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith(PREFIX + 'chat_thread:') || k === protectKey) continue;
    threads.push({ key: k, size: (localStorage.getItem(k) ?? '').length });
  }
  // 大的先删：释放空间效率最高
  threads.sort((a, b) => b.size - a.size);
  // 删掉一半（至少 1 个），为新写入腾空间
  const toRemove = Math.max(1, Math.ceil(threads.length / 2));
  for (const t of threads.slice(0, toRemove)) {
    localStorage.removeItem(t.key);
  }
}

export function save<T>(key: string, value: T): void {
  const fullKey = PREFIX + key;
  try {
    localStorage.setItem(fullKey, JSON.stringify(value));
  } catch {
    try {
      pruneLargestChatThreads(fullKey);
      localStorage.setItem(fullKey, JSON.stringify(value));
    } catch {
      // 配额仍不足：放弃本次持久化，保证 UI 不崩
    }
  }
}

export function remove(key: string): void {
  localStorage.removeItem(PREFIX + key);
}
