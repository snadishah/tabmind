// Builds bench/sessions.json once from bench/pages.txt with a fixed seed. Labels and splits are frozen before tuning.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const here = new URL('.', import.meta.url);
const lines = readFileSync(new URL('pages.txt', here), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('|'));
let seed = 20261223;
const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pages = lines.filter((l) => !l[0].endsWith('Q')).map(([split, topic, title, host, path], i) => ({ id: `p${i}`, split, topic: topic === '-' ? null : topic, title, url: `https://${host}.example/${path}` }));
const queries = lines.filter((l) => l[0].endsWith('Q')).map(([split, topic, text, n]) => {
  const target = pages.filter((p) => p.topic === topic)[Number(n) - 1];
  return { split: split.slice(0, -1), text, target: target.id };
});
const sessions = [];
for (const split of ['dev', 'test']) {
  const topics = [...new Set(pages.filter((p) => p.split === split && p.topic).map((p) => p.topic))];
  for (let s = 0; s < 8; s++) {
    const chosen = shuffle(topics).slice(0, 3 + (s % 3));
    const list = chosen.flatMap((t) => { const all = shuffle(pages.filter((p) => p.topic === t)); return all.slice(0, Math.min(all.length, 4 + Math.floor(rand() * 5))); });
    const noise = shuffle(pages.filter((p) => p.split === split && !p.topic)).slice(0, 2 + (s % 3));
    sessions.push({ id: `${split}-${s + 1}`, split, tabs: shuffle([...list, ...noise]).map((p) => p.id) });
  }
}
const body = JSON.stringify({ pages, queries, sessions }, null, 1);
writeFileSync(new URL('sessions.json', here), body);
console.log(sessions.length, 'sessions', pages.length, 'pages', queries.length, 'queries', createHash('sha256').update(body).digest('hex'));
