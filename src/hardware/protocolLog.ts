/** Ring buffer of recent protocol frames for Engineering Mode's protocol inspector. */
export interface ProtocolLogEntry {
  at: number;
  dir: 'tx' | 'rx';
  text: string;
}

const MAX = 200;

class ProtocolLog {
  private entries: ProtocolLogEntry[] = [];
  private listeners = new Set<() => void>();
  enabled = true;
  /** Increments on every change (for useSyncExternalStore). */
  version = 0;

  push(dir: 'tx' | 'rx', text: string) {
    if (!this.enabled) return;
    this.entries.push({ at: Date.now(), dir, text });
    if (this.entries.length > MAX) this.entries.splice(0, this.entries.length - MAX);
    this.version += 1;
    this.listeners.forEach((l) => l());
  }
  list(): readonly ProtocolLogEntry[] {
    return this.entries;
  }
  clear() {
    this.entries = [];
    this.version += 1;
    this.listeners.forEach((l) => l());
  }
  subscribe(l: () => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

export const protocolLog = new ProtocolLog();
