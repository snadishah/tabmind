// Renders the original TabMind mark to PNG with the test browser. Output is committed.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const svg = (s) => `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="${s < 32 ? '1.5 2.5 21 19' : '0 0 24 24'}"><path d="M7 3.500h5.200c.6 0 1.100.3 1.400.8L14.900 6.500H20A1.500 1.500 0 0 1 21.500 8v8.500A1.500 1.500 0 0 1 20 18H7a1.500 1.500 0 0 1-1.500-1.500V5A1.500 1.500 0 0 1 7 3.500Z" fill="#d69a5c"/><path d="M4 7h5.200c.6 0 1.100.3 1.400.8L11.900 10H17a1.500 1.500 0 0 1 1.500 1.500V19a1.500 1.500 0 0 1-1.500 1.500H4A1.500 1.500 0 0 1 2.500 19V8.500A1.500 1.500 0 0 1 4 7Z" fill="#344eba" stroke="#fff" stroke-width="1.200"/></svg>`;
const b = await chromium.launch(); const p = await b.newPage(); mkdirSync('public/icon', { recursive: true });
for (const s of [16, 32, 48, 96, 128]) { await p.setViewportSize({ width: s, height: s }); await p.setContent(`<style>body{margin:0;display:grid}</style>${svg(s)}`); await p.screenshot({ path: `public/icon/${s}.png`, omitBackground: true }); }
await b.close();
