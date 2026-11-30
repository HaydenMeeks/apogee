import { useState, useEffect, useRef } from 'react';
import { loadWeekNote, saveWeekNote } from '../supabase.js';
import { DAYS, shiftOptions, emptyRoster, rosterToText, textToRoster } from '../roster.js';

// Roster page: your shifts for a week, one row per day. Saves as you go.
// The Sunday review plans next week around it.
export default function RosterTab({ plan, user, rosterWeek, setRosterWeek }) {
  const start = new Date(plan.meta.startDate);
  const curWk = Math.max(0, Math.floor((new Date() - start) / (7 * 86400000)));
  const lastWk = plan.weeks.length - 1;
  const wk = rosterWeek ?? Math.min(curWk + 1, lastWk); // default: next week
  const [roster, setRoster] = useState(emptyRoster());
  const [state, setState] = useState(''); // '', 'saving', 'saved', 'error'
  const [loading, setLoading] = useState(true);
  const timer = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setState('');
    (async () => {
      const text = user ? await loadWeekNote(user.id, wk) : '';
      if (!cancelled) { setRoster(textToRoster(text || '')); setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [user, wk]);

  const save = next => {
    setRoster(next);
    if (!user) return;
    setState('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const ok = await saveWeekNote(user.id, wk, rosterToText(next));
      setState(ok ? 'saved' : 'error');
    }, 600);
  };

  const setDay = (i, patch) => save(roster.map((d, j) => (j === i ? { ...d, ...patch } : d)));

  const copyPrevious = async () => {
    if (!user || wk === 0) return;
    const text = await loadWeekNote(user.id, wk - 1);
    if (text) save(textToRoster(text));
  };

  const dateFor = i => { const d = new Date(start); d.setDate(d.getDate() + wk * 7 + i); return d; };
  const label = wk === curWk ? 'This week' : wk === curWk + 1 ? 'Next week' : `Week ${wk + 1}`;

  return (
    <div style={{ padding: '12px 12px 24px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <button aria-label="Previous week" disabled={wk <= 0} onClick={() => setRosterWeek(wk - 1)} style={arrow}>‹</button>
        <div style={{ flex: 1, textAlign: 'center' }}>
          <div style={{ fontFamily: 'Archivo Black, sans-serif', fontSize: 18, color: 'var(--text)' }}>{label}</div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>
            Week {wk + 1} · {dateFor(0).getDate()}/{dateFor(0).getMonth() + 1} – {dateFor(6).getDate()}/{dateFor(6).getMonth() + 1}
          </div>
        </div>
        <button aria-label="Next week" disabled={wk >= lastWk} onClick={() => setRosterWeek(wk + 1)} style={arrow}>›</button>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '8px 2px 10px' }}>
        <span style={{ fontSize: 12, color: 'var(--text2)' }}>Tap your shift start time. The Sunday review plans around it.</span>
        <span style={{ fontSize: 11, color: state === 'error' ? '#EF4444' : 'var(--muted)' }}>
          {state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : state === 'error' ? 'Couldn\'t save' : ''}
        </span>
      </div>

      {loading ? <div style={{ color: 'var(--muted)', fontSize: 13, padding: 12 }}>Loading…</div> : (
        <div style={{ display: 'grid', gap: 8 }}>
          {DAYS.map((day, i) => (
            <div key={day} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, padding: 10 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontFamily: 'Archivo Black, sans-serif', fontSize: 13, color: 'var(--text)' }}>{day} {dateFor(i).getDate()}</span>
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                  {(() => { const o = shiftOptions(i).find(x => x.id === roster[i].type); return o && o.id !== 'off' && o.id !== 'other' ? o.text : ''; })()}
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${shiftOptions(i).length}, 1fr)`, gap: 5 }}>
                {shiftOptions(i).map(t => {
                  const on = roster[i].type === t.id;
                  return (
                    <button key={t.id} onClick={() => setDay(i, { type: on ? '' : t.id })} aria-pressed={on}
                      aria-label={t.id === 'off' || t.id === 'other' ? t.label : `Shift ${t.text}`}
                      style={{ padding: '8px 0', borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer', fontVariantNumeric: 'tabular-nums',
                        border: `1px solid ${on ? 'var(--green)' : 'var(--border)'}`, background: on ? 'var(--green)' : 'transparent', color: on ? '#0A0A0A' : 'var(--text)' }}>
                      {t.label}
                    </button>
                  );
                })}
              </div>
              {(roster[i].type === 'other' || roster[i].note) && (
                <input value={roster[i].note} onChange={e => setDay(i, { note: e.target.value })} aria-label={`${day} note`}
                  placeholder={roster[i].type === 'other' ? 'Times, e.g. 0900–1700' : 'Note'}
                  style={noteInput} />
              )}
              {roster[i].type && roster[i].type !== 'other' && !roster[i].note && (
                <button onClick={() => setDay(i, { note: ' ' })} style={{ all: 'unset', cursor: 'pointer', fontSize: 11, color: 'var(--muted)', marginTop: 6, display: 'inline-block' }}>+ add a note</button>
              )}
            </div>
          ))}
          {wk > 0 && <button onClick={copyPrevious} style={{ ...arrow, width: '100%', height: 40, fontSize: 13, fontWeight: 700 }}>Copy last week's roster</button>}
        </div>
      )}
    </div>
  );
}

const arrow = { border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--text)', borderRadius: 10, width: 40, height: 40, cursor: 'pointer', fontSize: 18 };
const noteInput = { width: '100%', marginTop: 8, boxSizing: 'border-box', background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8, padding: '7px 10px', fontSize: 13, fontFamily: 'inherit' };
