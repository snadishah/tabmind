// Downloads the pinned sentence encoder and copies the WASM runtime. Every file is checked by SHA-256.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const lock = JSON.parse(await readFile(join(root, 'scripts/model-lock.json'), 'utf8'));
const sha = (b) => createHash('sha256').update(b).digest('hex');
const read = (f) => readFile(f).catch(() => null);

for (const [name, want] of Object.entries(lock.files)) {
  const to = join(root, 'public/models', lock.model, name);
  const have = await read(to);
  if (have && sha(have) === want) { console.log(`ok       ${name}`); continue; }
  const url = `https://huggingface.co/${lock.model}/resolve/${lock.revision}/${name}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  const body = Buffer.from(await res.arrayBuffer());
  if (sha(body) !== want) throw new Error(`Hash mismatch for ${name}. Refusing to use it.`);
  await mkdir(dirname(to), { recursive: true });
  await writeFile(to, body);
  console.log(`fetched  ${name} (${body.length} bytes)`);
}

const require = createRequire(await realpath(join(root, 'node_modules/@huggingface/transformers/package.json')));
const ort = dirname(require.resolve('onnxruntime-web'));
await mkdir(join(root, 'public/ort'), { recursive: true });
for (const [name, want] of Object.entries(lock.runtime)) {
  if (sha(await readFile(join(ort, name))) !== want) throw new Error(`Hash mismatch for ${name}. Did onnxruntime-web change?`);
  await copyFile(join(ort, name), join(root, 'public/ort', name));
  console.log(`runtime  ${name}`);
}
