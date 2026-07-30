export function uuid(): string {
  return crypto.randomUUID();
}

export function id(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Session expires before sandbox 7-day TTL (use 6 days). */
export function sessionExpiresAt(days = 6): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}
