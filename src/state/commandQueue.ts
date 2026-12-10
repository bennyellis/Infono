/**
 * Coalescing command queue: while a command for a key is in flight, only the most
 * recent follow-up is kept. Slider drags therefore send the latest value without
 * flooding the (eventually Bluetooth) link.
 */
export function createCommandQueue(onError: (key: string, error: unknown) => void) {
  const inflight = new Set<string>();
  const pending = new Map<string, () => Promise<unknown>>();
  let active = 0;
  const waiters: (() => void)[] = [];

  const settle = () => {
    if (active === 0 && pending.size === 0) waiters.splice(0).forEach((w) => w());
  };

  function run(key: string, fn: () => Promise<unknown>) {
    if (inflight.has(key)) {
      pending.set(key, fn);
      return;
    }
    inflight.add(key);
    active += 1;
    fn()
      .catch((e) => onError(key, e))
      .finally(() => {
        inflight.delete(key);
        active -= 1;
        const next = pending.get(key);
        if (next) {
          pending.delete(key);
          run(key, next);
        }
        settle();
      });
  }

  /** Resolves once every queued command has finished (used by tests and before resets). */
  function idle(): Promise<void> {
    if (active === 0 && pending.size === 0) return Promise.resolve();
    return new Promise((r) => waiters.push(r));
  }

  function clear() {
    pending.clear();
  }

  return { run, idle, clear };
}
