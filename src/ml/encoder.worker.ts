import { env, pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';
import { chunkText } from './chunk';
import { BATCH, DIM, MAX_TOKENS, MODEL_ID, type Encoded, type FromEncoder, type ToEncoder } from './protocol';

const scope = self as unknown as { postMessage(m: FromEncoder, transfer?: Transferable[]): void; onmessage: ((e: MessageEvent<ToEncoder>) => void) | null };
const cancelled = new Set<number>();
let pipe: FeatureExtractionPipeline | null = null;
let queue: Promise<void> = Promise.resolve();
const say = (m: FromEncoder, t: Transferable[] = []) => scope.postMessage(m, t);
/** Lets queued cancel messages arrive between batches. */
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

async function load(m: Extract<ToEncoder, { type: 'load' }>): Promise<void> {
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.useBrowserCache = false;
  env.useWasmCache = false;
  env.localModelPath = m.modelPath;
  const wasm = env.backends.onnx.wasm!;
  wasm.wasmPaths = m.wasmPath;
  wasm.numThreads = 1; // extension pages are not cross-origin isolated
  wasm.proxy = false;
  const t = performance.now();
  const make = (device: 'wasm' | 'webgpu') => pipeline('feature-extraction', MODEL_ID, { dtype: 'q8', device, local_files_only: true });
  const gpu = m.gpu && !!(await (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter().catch(() => null));
  let device: 'wasm' | 'webgpu' = 'wasm';
  if (gpu) try { pipe = await make('webgpu'); await pipe('warm up', { pooling: 'mean', normalize: true }); device = 'webgpu'; } catch { pipe = null; }
  pipe ??= await make('wasm');
  say({ type: 'ready', device, ms: performance.now() - t });
}

async function embed(job: number, texts: string[]): Promise<void> {
  if (!pipe) throw new Error('The model is not loaded.');
  const count = (s: string) => pipe!.tokenizer.encode(s, { add_special_tokens: false }).length;
  for (let start = 0; start < texts.length; start += BATCH) {
    await breathe();
    if (cancelled.has(job)) { cancelled.delete(job); say({ type: 'done', job, cancelled: true }); return; }
    const chunks = texts.slice(start, start + BATCH).map((t) => chunkText(t, MAX_TOKENS, count));
    const flat = chunks.flat();
    const parts: Float32Array[] = [];
    for (let i = 0; i < flat.length; i += BATCH) {
      const out = await pipe(flat.slice(i, i + BATCH).map((c) => c.text), { pooling: 'mean', normalize: true });
      const data = out.data as Float32Array;
      for (let k = 0; k * DIM < data.length; k++) parts.push(data.slice(k * DIM, (k + 1) * DIM));
      out.dispose();
    }
    let at = 0;
    const results: Encoded[] = chunks.map((list) => {
      const data = new Float32Array(list.length * DIM);
      list.forEach((_, i) => data.set(parts[at++]!, i * DIM));
      return { data, spans: list.flatMap((c) => [c.start, c.end]) };
    });
    say({ type: 'batch', job, start, results }, results.map((r) => r.data.buffer as ArrayBuffer));
  }
  cancelled.delete(job);
  say({ type: 'done', job, cancelled: false });
}

scope.onmessage = ({ data: m }) => {
  if (m.type === 'cancel') { cancelled.add(m.job); return; }
  queue = queue.then(async () => {
    if (m.type === 'load') await load(m).catch((e: unknown) => say({ type: 'load-failed', message: String((e as Error)?.message ?? e) }));
    else await embed(m.job, m.texts).catch((e: unknown) => say({ type: 'job-failed', job: m.job, message: String((e as Error)?.message ?? e) }));
  });
};
