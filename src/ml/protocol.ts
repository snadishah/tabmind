/** Pinned encoder. scripts/fetch-model.mjs checks these files by SHA-256. */
export const MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
export const MODEL_REVISION = '751bff37182d3f1213fa05d7196b954e230abad9';
export const ENCODER_KEY = `minilm-l6-v2-q8-${MODEL_REVISION.slice(0, 8)}`;
export const DIM = 384;
/** The model was trained on 256 word pieces including two markers. */
export const MAX_TOKENS = 254;
export const BATCH = 8;

export type ToEncoder =
  | { type: 'load'; modelPath: string; wasmPath: string; gpu: boolean }
  | { type: 'embed'; job: number; texts: string[] }
  | { type: 'cancel'; job: number };

export interface Encoded { data: Float32Array; spans: number[] }
export type FromEncoder =
  | { type: 'ready'; device: 'wasm' | 'webgpu'; ms: number }
  | { type: 'load-failed'; message: string }
  | { type: 'batch'; job: number; start: number; results: Encoded[] }
  | { type: 'done'; job: number; cancelled: boolean }
  | { type: 'job-failed'; job: number; message: string };
