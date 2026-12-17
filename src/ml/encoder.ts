import type { Encoded, FromEncoder, ToEncoder } from './protocol';

export type EncoderState =
  | { status: 'idle' } | { status: 'loading' } | { status: 'ready'; device: 'wasm' | 'webgpu'; ms: number } | { status: 'failed'; message: string };

export interface EmbedOptions { signal?: AbortSignal; onBatch?: (start: number, results: Encoded[]) => void | Promise<void> }
interface Job { texts: number; results: Encoded[]; opts: EmbedOptions; resolve(r: Encoded[]): void; reject(e: Error): void }

export const aborted = (): Error => new DOMException('Stopped', 'AbortError');

/** Owns one encoder worker. Loads on first use and can be thrown away at any time. */
export class Encoder {
  private worker: Worker | null = null;
  private jobs = new Map<number, Job>();
  private next = 1;
  private loading: Promise<void> | null = null;
  private listeners = new Set<() => void>();
  state: EncoderState = { status: 'idle' };

  constructor(private make: () => Worker, private paths: { modelPath: string; wasmPath: string }, private gpu: () => boolean) {}

  subscribe = (l: () => void): (() => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  getState = (): EncoderState => this.state;
  private set(s: EncoderState) { this.state = s; this.listeners.forEach((l) => l()); }

  load(): Promise<void> {
    this.loading ??= new Promise<void>((resolve, reject) => {
      this.set({ status: 'loading' });
      const w = (this.worker = this.make());
      const fail = (message: string) => { this.set({ status: 'failed', message }); this.failAll(message); w.terminate(); this.worker = null; reject(new Error(message)); };
      w.onerror = (e) => fail(e.message || 'The language model stopped unexpectedly.');
      w.onmessage = ({ data: m }: MessageEvent<FromEncoder>) => {
        if (m.type === 'ready') { this.set({ status: 'ready', device: m.device, ms: m.ms }); resolve(); }
        else if (m.type === 'load-failed') fail(m.message);
        else this.handle(m);
      };
      this.post({ type: 'load', ...this.paths, gpu: this.gpu() });
    });
    return this.loading;
  }

  private post(m: ToEncoder) { this.worker?.postMessage(m); }

  private handle(m: Extract<FromEncoder, { job: number }>) {
    const job = this.jobs.get(m.job);
    if (!job) return; // an obsolete result
    if (m.type === 'batch') { m.results.forEach((r, i) => { job.results[m.start + i] = r; }); void job.opts.onBatch?.(m.start, m.results); }
    else if (m.type === 'done') { this.jobs.delete(m.job); if (m.cancelled) job.reject(aborted()); else job.resolve(job.results); }
    else { this.jobs.delete(m.job); job.reject(new Error(m.message)); }
  }

  async embed(texts: string[], opts: EmbedOptions = {}): Promise<Encoded[]> {
    if (opts.signal?.aborted) throw aborted();
    if (!texts.length) return [];
    await this.load();
    if (opts.signal?.aborted) throw aborted();
    const job = this.next++;
    return new Promise((resolve, reject) => {
      this.jobs.set(job, { texts: texts.length, results: [], opts, resolve, reject });
      opts.signal?.addEventListener('abort', () => {
        if (!this.jobs.delete(job)) return;
        this.post({ type: 'cancel', job });
        reject(aborted());
      }, { once: true });
      this.post({ type: 'embed', job, texts });
    });
  }

  private failAll(message: string) { for (const j of this.jobs.values()) j.reject(new Error(message)); this.jobs.clear(); }

  /** Frees the model's memory and lets the next use start again. */
  dispose() { this.failAll('Stopped'); this.worker?.terminate(); this.worker = null; this.loading = null; this.set({ status: 'idle' }); }
}
