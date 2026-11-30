// Roster: one entry per day, stored in week_notes.shifts as readable lines so the
// Sunday review (and the coach) can read it as plain text, e.g.
//   Mon: Early 0530–1330
//   Tue: Off — out all day
//   Wed: Other 0900–1700
export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const SHIFT_TYPES = [
  { id: 'off', label: 'Off', text: 'Off' },
  { id: 'early', label: 'Early', text: 'Early 0530–1330' },
  { id: 'late', label: 'Late', text: 'Late 1330–2130' },
  { id: 'other', label: 'Other', text: 'Other' },
];

export const emptyRoster = () => DAYS.map(() => ({ type: '', note: '' }));

export function rosterToText(roster) {
  return roster.map((d, i) => {
    if (!d.type && !d.note) return null;
    const t = SHIFT_TYPES.find(s => s.id === d.type);
    const base = t ? t.text : '';
    const note = (d.note || '').trim();
    if (!base) return `${DAYS[i]}: ${note}`;
    return note ? `${DAYS[i]}: ${base} — ${note}` : `${DAYS[i]}: ${base}`;
  }).filter(Boolean).join('\n');
}

export function textToRoster(text) {
  const r = emptyRoster();
  if (!text) return r;
  text.split('\n').forEach(line => {
    const m = line.match(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun):\s*(.*)$/);
    if (!m) return;
    const i = DAYS.indexOf(m[1]);
    let rest = m[2];
    let note = '';
    const dash = rest.indexOf(' — ');
    if (dash >= 0) { note = rest.slice(dash + 3); rest = rest.slice(0, dash); }
    const t = SHIFT_TYPES.find(s => rest === s.text || (s.id === 'other' && rest.startsWith('Other')));
    if (t) r[i] = { type: t.id, note };
    else r[i] = { type: '', note: rest + (note ? ` — ${note}` : '') };
  });
  return r;
}

export const rosterFilled = text => Boolean(text && text.trim());
