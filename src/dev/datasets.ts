import { DEMO_WINDOWS } from '../domain/demo';
import type { SimTab } from '../platform/simulated';

/** Test data for the interface. Built only with `--mode fixtures` or the dev server, never into a release. */
export const SETS = { demo: 'Demo', worst: 'Worst case', empty: 'Empty', one: 'One', many: '1,000 tabs' } as const;
export type SetName = keyof typeof SETS;

const t = (url: string, title: string, extra: Partial<SimTab> = {}): SimTab => ({ url, title, ...extra });

const WORST: SimTab[][] = [
  [
    t('https://docs.northwind-industries-holdings.example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a?tab=comments&filter=unresolved', 'Q3 Board Deck — FINAL (revised) v12 [approved by legal and by Aleksandra Wiśniewska-Kowalczyk, please don’t edit].pdf', { active: true, audible: true, pinned: true }),
    t('https://docs.northwind-industries-holdings.example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4b', 'Q3 Board Deck — FINAL (revised) v13 [approved by legal and by Aleksandra Wiśniewska-Kowalczyk, please don’t edit].pdf'),
    t('https://a.test/', 'x'),
    t('https://blank.example.org/', ''),
    t('https://spaces.example.org/', '     '),
    t('https://ar.example.org/', 'دليل إعادة توجيه الروابط: كيف تعمل بروتوكولات التوجيه (OSPF) في الشبكات؟'),
    t('https://he.example.org/', 'מדריך מלא לניתוב ברשתות מחשבים'),
    t('https://ja.example.org/', 'ルーティングプロトコルの完全ガイド：リンクステート型と距離ベクトル型の違いを基礎から学ぶための長い長い記事'),
    t('https://vi.example.org/', 'Đặng Thị Ngọc Hân – Hướng dẫn định tuyến mạng máy tính'),
    t('https://de.example.org/', 'Benachrichtigungseinstellungen und Rindfleischetikettierungsüberwachungsaufgabenübertragungsgesetz'),
    t('https://emoji.example.org/', '👩🏽‍💻🦊🎉 (3) New messages 🏳️‍🌈'),
    t('https://html.example.org/', '<script>alert(1)</script> &amp; **bold** <b>not markup</b>'),
    t('https://line.example.org/', 'Line one\nLine two\tand a tab'),
    t('https://camera.example.org/', 'IMG_20250914_183022_HDR_portrait_edited_edited_final_FINAL_use_this_one_please_not_the_other.HEIC'),
    t('https://xn--mnchen-3ya.example/', 'München, Straßenbahnfahrplan'),
    t('https://192.168.0.1:8443/admin', 'Router admin (no name, only an address)'),
    t('https://shared.example.org/doc', 'Untitled document'), t('https://shared.example.org/doc', 'Untitled document'), t('https://shared.example.org/doc#two', 'Untitled document'),
  ],
  [t('https://alone.example.org/', 'The only tab in its window')],
  Array.from({ length: 44 }, (_, i) => t(`https://bugs.example.org/issues/${1000 + i}`, `Paramètres de confidentialité et de sécurité, régression ${i + 1} sur 44 dans le module d’authentification`)),
  ...Array.from({ length: 7 }, (_, i) => [t(`https://w${i}.example.org/`, `Forgotten window ${i + 1}`)]),
];

const TOPICS = ['routing protocol', 'React debugging', 'tax return', 'Lisbon trip', 'garden planning', 'thesis chapter', 'guitar practice', 'home insurance'];
const MANY: SimTab[][] = [0, 1, 2, 3].map((w) => Array.from({ length: 250 }, (_, i) => { const topic = TOPICS[(i + w) % 8]!; return t(`https://${topic.replace(' ', '-').toLowerCase()}.example/${w}/${i}`, `${topic}: note ${w * 250 + i + 1}`); }));

export const datasets: Record<SetName, SimTab[][]> = { demo: DEMO_WINDOWS, worst: WORST, empty: [], one: [[t('https://alone.example.org/', 'One tab', { active: true })]], many: MANY };
export const chosenSet = (): SetName => { const n = new URLSearchParams(location.search).get('data'); return n && n in SETS ? (n as SetName) : 'demo'; };
