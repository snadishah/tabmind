import { chosenSet, SETS } from './datasets';

/** Plain on purpose. It is test equipment, not part of the design. */
export default function DataSwitch() {
  const now = chosenSet();
  return (
    <div role="group" aria-label="Test data" style={{ position: 'fixed', left: '50%', bottom: 8, transform: 'translateX(-50%)', zIndex: 95, display: 'flex', gap: 2, padding: 3, borderRadius: 8, background: '#d9d9d9', font: '12px system-ui', opacity: 0.94 }}>
      {Object.entries(SETS).map(([k, name]) => <a key={k} href={`?demo&data=${k}${location.hash}`} style={{ padding: '4px 9px', borderRadius: 6, textDecoration: 'none', color: '#222', background: k === now ? '#fff' : 'none' }}>{name}</a>)}
    </div>
  );
}
