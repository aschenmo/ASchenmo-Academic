import { useEffect, useState } from 'react';
import { subscribeToasts, type ToastKind } from '../lib/toast';

type Item = { id: string; message: string; kind: ToastKind };

export function ToastHost() {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => subscribeToasts(setItems), []);
  if (!items.length) return null;
  return (
    <div className="toast-host" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          <i
            className={`bi ${
              t.kind === 'ok'
                ? 'bi-check-circle-fill'
                : t.kind === 'err'
                  ? 'bi-x-circle-fill'
                  : 'bi-info-circle-fill'
            }`}
          />
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );
}
