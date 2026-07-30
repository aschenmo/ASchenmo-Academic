/** Lightweight global toast (no React context required). */

export type ToastKind = 'ok' | 'err' | 'info';

type ToastItem = {
  id: string;
  message: string;
  kind: ToastKind;
};

const listeners = new Set<(items: ToastItem[]) => void>();
let items: ToastItem[] = [];

function emit() {
  const snap = [...items];
  listeners.forEach((fn) => {
    try {
      fn(snap);
    } catch {
      // ignore
    }
  });
}

export function subscribeToasts(fn: (items: ToastItem[]) => void): () => void {
  listeners.add(fn);
  fn([...items]);
  return () => listeners.delete(fn);
}

export function showToast(message: string, kind: ToastKind = 'ok', ms = 2200): void {
  const id = crypto.randomUUID();
  items = [...items.filter((t) => t.message !== message), { id, message, kind }];
  emit();
  window.setTimeout(() => {
    items = items.filter((t) => t.id !== id);
    emit();
  }, ms);
}
