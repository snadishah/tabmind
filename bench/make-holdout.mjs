// Usage: node bench/make-holdout.mjs holdout 25122026. Builds bench/<name>.json from <name>.txt with a fixed seed. Hashes are recorded in docs/evaluation.md before any scoring.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const here = new URL('.', import.meta.url);
const [name, start] = process.argv.slice(2);
let seed = Number(start);
const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pages = readFileSync(new URL(`${name}.txt`, here), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('|'))
  .map(([topic, title, host, path], i) => ({ id: `${name[0]}${i}`, split: name, topic: topic === '-' ? null : topic, title: title.trim(), url: `https://${host}.example/${path}` }));
const topics = [...new Set(pages.filter((p) => p.topic).map((p) => p.topic))];
const sessions = [];
for (let s = 0; s < 24; s++) {
  const list = shuffle(topics).slice(0, 3 + (s % 3)).flatMap((t) => shuffle(pages.filter((p) => p.topic === t)).slice(0, 4 + Math.floor(rand() * 5)));
  const noise = shuffle(pages.filter((p) => !p.topic)).slice(0, 2 + (s % 3));
  sessions.push({ id: `${name}-${s + 1}`, split: name, tabs: shuffle([...list, ...noise]).map((p) => p.id) });
}
const body = JSON.stringify({ pages, sessions }, null, 1);
writeFileSync(new URL(`${name}.json`, here), body);
console.log(sessions.length, 'sessions', pages.length, 'pages', createHash('sha256').update(body).digest('hex'));
