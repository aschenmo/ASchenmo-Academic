import { VizSpec } from './vizSpec';

// VIZ-5: 轻量事件总线，解耦"谁产生 spec"与"谁消费 spec"，
type VizPayload = { spec: VizSpec; source: string };
const listeners = new Set<(p: VizPayload) => void>();

export function publishViz(p: VizPayload) {
  listeners.forEach((f) => f(p));
}

export function subscribeViz(f: (p: VizPayload) => void) {
  listeners.add(f);
  return () => { listeners.delete(f); };
}
