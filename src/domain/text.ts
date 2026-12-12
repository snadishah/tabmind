import { hostOf, parseUrl, redactUrl } from './url';

const STOP = new Set(('a an the and or but if then else of to in on at by for from with without into onto over under about as is are was were be been being do does did done have has had having i me my we our you your he she it its they them their this that these those there here what which who whom when where why how not no nor so than too very can could should would will just also any some all each other more most such only own same up down out off again once page site website link links tab tabs web www com org net html htm php index home new vs via using use used get got let me show find found saw see look looking one ones thing stuff'
  // Small words from other common languages, so they never name a group. Words that mean something in English are left out.
  + ' de la le les du des un une et dans sur pour avec par au aux est qui que ce ces el los las del con para por una unos und der das dem ein eine einen für mit von zu im auf ist nicht il di della nel per che da dos uma com em').split(' '));

const SUFFIXES = ['izations', 'ization', 'ations', 'ation', 'ences', 'ence', 'ency', 'ances', 'ance', 'ments', 'ment', 'ings', 'ing', 'ers', 'er', 'ed', 'ies', 'es', 'ly', 'ent', 's', 'e', 'y'];

/** A deliberately small English stemmer: "routers", "routing" and "router" meet at "rout". */
export function stem(word: string): string {
  if (word.length < 4 || /\d/.test(word) || /[^a-z]/.test(word)) return word;
  for (const s of SUFFIXES) {
    if (word.endsWith(s) && word.length - s.length >= (s.length === 1 ? 3 : 4) && !(s === 's' && word.endsWith('ss'))) {
      let base = word.slice(0, -s.length);
      if (s === 's' || s === 'es') return stem(base);
      if (/([bdgkmnprt])\1$/.test(base)) base = base.slice(0, -1);
      return base;
    }
  }
  return word;
}

export interface Token { stem: string; surface: string; start: number; end: number }

const WORD = /[\p{L}\p{N}]+(?:[+#]+(?![\p{L}\p{N}]))?/gu;
const fold = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');

/** Every word with its position, stopwords included. */
export function words(text: string): Token[] {
  return [...text.matchAll(WORD)].map((m) => {
    const f = fold(m[0]);
    return { stem: stem(f), surface: m[0], start: m.index, end: m.index + m[0].length };
  });
}

export const isStop = (surface: string): boolean => STOP.has(fold(surface));

export function tokens(text: string): Token[] {
  return words(text).filter((t) => !isStop(t.surface) && (t.surface.length > 1 || /\p{Lo}/u.test(t.surface)) && !/^\d{5,}$/.test(t.surface));
}

/** Readable words from the address, without ids, sensitive values or file extensions. */
export function pathWords(raw: string): string {
  const u = parseUrl(redactUrl(raw).url);
  if (!u) return '';
  let path = u.pathname;
  try { path = decodeURIComponent(path); } catch { /* keep encoded text */ }
  return `${path} ${u.hash.slice(1)}`
    .replace(/\.(html?|php|aspx?|pdf)\b/gi, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[^\p{L}\p{N}+#]+/u)
    .filter((w) => w.length > 1 && w.length < 24 && !/^[0-9a-f]{6,}$/i.test(w) && !/^\d+$/.test(w))
    .join(' ');
}

export const domainWords = (raw: string): string => hostOf(raw).split('.').slice(0, -1).join(' ');

/** Text given to the sentence encoder. Change PREPROCESS_VERSION whenever this changes. */
export const PREPROCESS_VERSION = 'p1';
export function encoderText(title: string, url: string): string {
  const head = title.trim() || pathWords(url) || hostOf(url);
  const words = `${domainWords(url)} ${title.trim() ? pathWords(url) : ''}`.trim();
  return words ? `${head}. ${words}` : head;
}
