import type { IncomingMessage } from 'node:http';
import { Transform } from 'node:stream';

// One gate for both download slots. Waiting keeps the pipeline (and its hash) intact.
export class DownloadPause {
  private stopped = false;
  private readonly changes = new Set<(paused: boolean) => void>();
  get paused() { return this.stopped; }

  set(paused: boolean) {
    if (paused === this.stopped) return;
    this.stopped = paused;
    for (const listener of this.changes) listener(paused);
  }

  async wait(signal?: AbortSignal) {
    signal?.throwIfAborted();
    while (this.stopped) {
      await new Promise<void>((resolve, reject) => {
        const cleanup = () => {
          this.changes.delete(resume);
          signal?.removeEventListener('abort', abort);
        };
        const resume = () => { cleanup(); resolve(); };
        const abort = () => { cleanup(); reject(signal?.reason); };
        this.changes.add(resume);
        signal?.addEventListener('abort', abort, { once: true });
      });
      signal?.throwIfAborted();
    }
  }

  // User-initiated backpressure must not trigger the HTTP inactivity timer.
  track(response: IncomingMessage) {
    const socket = response.socket;
    const timeout = socket?.timeout;
    if (!timeout || !socket) return;
    const change = (paused: boolean) => {
      if (response.socket === socket && !socket.destroyed) socket.setTimeout(paused ? 0 : timeout);
    };
    this.changes.add(change);
    if (this.paused) change(true);
    return () => {
      this.changes.delete(change);
      if (this.paused) change(false);
    };
  }
}

export function byteMeter(gate: DownloadPause | undefined, signal: AbortSignal | undefined, consume: (chunk: Buffer) => void) {
  return new Transform({ transform(chunk: Buffer, _, callback) {
    const pass = () => {
      if (this.destroyed) return callback();
      try { consume(chunk); }
      catch (error) { callback(error as Error); return; }
      callback(null, chunk);
    };
    if (gate?.paused) void gate.wait(signal).then(pass, callback);
    else pass();
  } });
}
