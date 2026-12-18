import type { SVGProps } from 'react';

/** Original icon family: 20 px grid, 1.6 px round strokes, colour from text. */
const PATHS = {
  search: 'M9 14.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11ZM13.2 13.2 17 17',
  close: 'M5 5l10 10M15 5 5 15',
  more: 'M4.5 10h.01M10 10h.01M15.5 10h.01',
  grip: 'M7.5 5h.01M7.5 10h.01M7.5 15h.01M12.5 5h.01M12.5 10h.01M12.5 15h.01',
  move: 'M3 6h7M3 10h5M3 14h7M12 6.5 15.5 10 12 13.5M15.5 10H11',
  tabs: 'M3 7.5V15a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 17 15V8.5A1.5 1.5 0 0 0 15.5 7H11L9.5 4.5h-5A1.5 1.5 0 0 0 3 6v1.5Z',
  archive: 'M3.5 4h13v3.5h-13zM4.5 7.5V15A1.5 1.5 0 0 0 6 16.5h8a1.5 1.5 0 0 0 1.5-1.5V7.5M8 11h4',
  settings: 'M3 6h6M13 6h4M11 4v4M3 14h3M10 14h7M8 12v4',
  import: 'M10 3v9M6.5 8.5 10 12l3.5-3.5M4 13.5V15a1.5 1.5 0 0 0 1.5 1.5h9A1.5 1.5 0 0 0 16 15v-1.5',
  export: 'M10 12V3M6.5 6.5 10 3l3.5 3.5M4 13.5V15a1.5 1.5 0 0 0 1.5 1.5h9A1.5 1.5 0 0 0 16 15v-1.5',
  menu: 'M3 5.5h14M3 10h14M3 14.5h14',
  panel: 'M3 4h14v12H3zM12 4v12',
  check: 'M4.5 10.5 8.5 14.5 15.5 6',
  info: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM10 9.5V13.5M10 6.7h.01',
  warn: 'M10 3.5 17.5 16h-15L10 3.5ZM10 8.5v3.5M10 14h.01',
  play: 'M5 10h10M10 5l5 5-5 5',
  demo: 'M7.5 3h5M8.5 3v5L4 15a1 1 0 0 0 .9 1.5h10.2A1 1 0 0 0 16 15l-4.5-7V3M6.3 12h7.4',
  keyboard: 'M2.5 5.5h15v9h-15zM5.5 8.5h.01M8.5 8.5h.01M11.5 8.5h.01M14.5 8.5h.01M7 11.5h6',
  history: 'M4 10a6 6 0 1 0 2-4.5M4 3.5V6.500h3M10 7v3.300l2 1.500',
  trash: 'M4 5.5h12M8 5.5V4h4v1.500M5.500 5.500 6.200 16h7.600l.7-10.500M8.500 8.500v5M11.500 8.500v5',
} as const;
export type IconName = keyof typeof PATHS;
const DOTS = new Set<IconName>(['more', 'grip']);

export function Icon({ name, size = 18, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={DOTS.has(name) ? 2.4 : 1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}><path d={PATHS[name]} /></svg>;
}

/** The TabMind mark: one file tab saved behind another. */
export function Mark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 3.500h5.200c.6 0 1.100.3 1.400.8L14.900 6.500H20A1.500 1.500 0 0 1 21.500 8v8.500A1.500 1.500 0 0 1 20 18H7a1.500 1.500 0 0 1-1.500-1.500V5A1.500 1.500 0 0 1 7 3.500Z" fill="var(--g2e)" />
      <path d="M4 7h5.200c.6 0 1.100.3 1.400.8L11.900 10H17a1.500 1.500 0 0 1 1.500 1.500V19a1.500 1.500 0 0 1-1.500 1.500H4A1.500 1.500 0 0 1 2.500 19V8.500A1.500 1.500 0 0 1 4 7Z" fill="var(--accent)" stroke="var(--paper)" strokeWidth="1.500" />
    </svg>
  );
}
