// Small tag shown on sessions whose data came from a linked COROS activity.
export const isFromCoros = completion => typeof completion?.notes === 'string' && completion.notes.startsWith('From COROS');

export default function CorosTag() {
  return (
    <span title="Linked from COROS" style={{
      display: 'inline-flex', alignItems: 'center', gap: 3, flexShrink: 0,
      background: '#E30613', color: '#fff', borderRadius: 4, padding: '1px 5px',
      fontFamily: 'Exo 2, sans-serif', fontSize: 8, fontWeight: 800, letterSpacing: 1, lineHeight: '13px',
    }}>
      <svg width="7" height="7" viewBox="0 0 10 10" aria-hidden="true"><path d="M6 0 1 6h3.5L3.5 10 9 3.8H5.4z" fill="#fff"/></svg>
      COROS
    </span>
  );
}
