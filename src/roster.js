// Roster: one entry per day, stored in week_notes.shifts as readable lines so the
// Sunday review (and the coach) can read it as plain text, e.g.
//   Mon: 0530–1330
//   Tue: Off — out all day
//   Wed: Other — 0900–1700
export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// Hayden's roster shifts. Weekend shifts assumed 8 hours like weekdays.
const WEEKDAY_SHIFTS = ['0530–1330', '0600–1400', '1100–1900', '1200–2000', '1300–2100'];
const WEEKEND_SHIFTS = ['0530–1330', '0700–1500', '1100–1900', '1300–2100'];

// Options for a given day index (0 = Mon … 6 = Sun). id is what's stored; label is the button text.
export function shiftOptions(dayIdx) {
  const shifts = dayIdx >= 5 ? WEEKEND_SHIFTS : WEEKDAY_SHIFTS;
  return [
    { id: 'off', label: 'Off', text: 'Off' },
    ...shifts.map(s => ({ id: s, label: s.slice(0, 4), text: s })),
    { id: 'other', label: 'Other', text: 'Other' },
  ];
}

export const emptyRoster = () => DAYS.map(() => ({ type: '', note: '' }));

export function rosterToText(roster) {
  return roster.map((d, i) => {
    const note = (d.note || '').trim();
    if (!d.type && !note) return null;
    const opt = shiftOptions(i).find(o => o.id === d.type);
    const base = opt ? opt.text : '';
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
    // Older entries like "Early 0530–1330" still map to their shift time.
    const time = (rest.match(/\d{4}–\d{4}/) || [])[0];
    const opts = shiftOptions(i);
    const opt = opts.find(o => o.text === rest) || (time && opts.find(o => o.id === time));
    if (opt) r[i] = { type: opt.id, note };
    else if (/^Other/.test(rest)) r[i] = { type: 'other', note };
    else r[i] = { type: 'other', note: [rest, note].filter(Boolean).join(' — ') };
  });
  return r;
}

export const rosterFilled = text => Boolean(text && text.trim());
