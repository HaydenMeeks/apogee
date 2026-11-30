import { useState, useEffect, useCallback } from 'react';
import { loadInboxActivities, assignActivityInDB, dismissActivityInDB } from '../supabase.js';

// Activities inbox: runs synced from COROS that haven't been matched to a session yet.
// Each shows a suggested session; one tap assigns it and ticks the session with time + km.
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const fmtDuration = sec => {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};

// Sessions laid out per day for a week (uses his saved layout if he rearranged it).
function daysForWeek(week) {
  if (week?.layout?.days) return week.layout.days;
  if (Array.isArray(week?.days)) return week.days.map(d => d.sessionIds);
  return [[], [], [], [], [], [], []];
}

// Where an activity falls in the plan, and the best unticked run session to match it to.
export function suggest(activity, plan, completions) {
  const start = new Date(plan.meta.startDate);
  const t = new Date(activity.start_time);
  const local = new Date(t.toLocaleString('en-US', { timeZone: 'Australia/Melbourne' }));
  const dayNo = Math.floor((new Date(local.getFullYear(), local.getMonth(), local.getDate()) - new Date(start.getFullYear(), start.getMonth(), start.getDate())) / 86400000);
  const wk = Math.floor(dayNo / 7), di = ((dayNo % 7) + 7) % 7;
  const week = plan.weeks[wk];
  if (!week) return { wk, di, options: [], best: null };
  const byId = Object.fromEntries(week.sessions.map(s => [s.id, s]));
  const runs = week.sessions.filter(s => !s.isGym);
  const open = runs.filter(s => !completions[`${wk}_${s.id}`]?.done);
  const sameDay = daysForWeek(week)[di]?.map(id => byId[id]).filter(s => s && !s.isGym && !completions[`${wk}_${s.id}`]?.done) || [];
  // Same day first; otherwise the open run whose planned km is closest.
  const closest = [...open].sort((a, b) => Math.abs((a.km || 0) - activity.distance_km) - Math.abs((b.km || 0) - activity.distance_km));
  const best = sameDay.sort((a, b) => Math.abs((a.km || 0) - activity.distance_km) - Math.abs((b.km || 0) - activity.distance_km))[0] || closest[0] || null;
  return { wk, di, options: runs, best };
}

export default function ActivityInbox({ onExtra, plan, user, completions, tickSession }) {
  const [items, setItems] = useState([]);
  const [picking, setPicking] = useState(null); // activity id showing the session picker
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    if (!user) return;
    const since = new Date(Date.now() - 21 * 86400000).toISOString();
    setItems(await loadInboxActivities(user.id, since));
  }, [user]);

  useEffect(() => { load(); }, [load]);

  if (!items.length) return null;

  const assign = async (a, wk, session) => {
    setBusy(a.id);
    await tickSession(wk, session.id, {
      time: fmtDuration(a.duration_sec || 0),
      dist: String(Number(a.distance_km).toFixed(2)),
      notes: `From COROS${a.avg_hr ? ` · avg HR ${a.avg_hr}` : ''}`,
    });
    const ok = await assignActivityInDB(user.id, a.id, wk, session.id);
    if (ok) setItems(prev => prev.filter(x => x.id !== a.id));
    setPicking(null); setBusy(null);
  };

  // Ran on top of the plan: keep it as an extra session for that week (counts toward km/hrs).
  const markExtra = async (a, wk) => {
    setBusy(a.id);
    if (await assignActivityInDB(user.id, a.id, wk, 'extra')) {
      setItems(prev => prev.filter(x => x.id !== a.id));
      onExtra && onExtra(wk);
    }
    setBusy(null);
  };

  const ignore = async a => {
    setBusy(a.id);
    if (await dismissActivityInDB(user.id, a.id)) setItems(prev => prev.filter(x => x.id !== a.id));
    setBusy(null);
  };

  return (
    <div style={{ background: 'var(--card)', border: '1px solid var(--green)', borderRadius: 13, padding: 12, margin: '0 12px 12px' }}>
      <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 10, fontWeight: 700, letterSpacing: 1.5, color: 'var(--muted)', marginBottom: 8 }}>
        NEW FROM COROS · {items.length}
      </div>
      <div style={{ display: 'grid', gap: 10 }}>
        {items.map(a => {
          const { wk, options, best } = suggest(a, plan, completions);
          const when = new Date(a.start_time).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Australia/Melbourne' });
          return (
            <div key={a.id} style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
                {when} · {Number(a.distance_km).toFixed(1)}km · {fmtDuration(a.duration_sec || 0)}
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                {a.name || 'Run'}{a.avg_hr ? ` · avg HR ${a.avg_hr}` : ''}{plan.weeks[wk] ? ` · week ${wk + 1}` : ' · outside the plan'}
              </div>
              {picking === a.id ? (
                <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
                  {options.map(s => {
                    const sDay = daysForWeek(plan.weeks[wk]).findIndex(ids => ids.includes(s.id));
                    const done = completions[`${wk}_${s.id}`]?.done;
                    return (
                      <button key={s.id} disabled={busy === a.id} onClick={() => assign(a, wk, s)} style={{ ...rowBtn, opacity: done ? 0.5 : 1 }}>
                        {sDay >= 0 ? `${DAY_NAMES[sDay]} · ` : ''}{s.name} {s.km ? `(${s.km}km)` : ''}{done ? ' · done' : ''}
                      </button>
                    );
                  })}
                  <button onClick={() => setPicking(null)} style={{ all: 'unset', cursor: 'pointer', fontSize: 12, color: 'var(--muted)' }}>Cancel</button>
                </div>
              ) : (
                <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                  {best && (
                    <button disabled={busy === a.id} onClick={() => assign(a, wk, best)} style={{ ...pill, background: 'var(--green)', color: '#0A0A0A', borderColor: 'var(--green)' }}>
                      ✓ {best.name}
                    </button>
                  )}
                  {options.length > 0 && <button onClick={() => setPicking(a.id)} style={pill}>Other session</button>}
                  {plan.weeks[wk] && <button disabled={busy === a.id} onClick={() => markExtra(a, wk)} style={pill}>+ Extra</button>}
                  <button disabled={busy === a.id} onClick={() => ignore(a)} style={{ ...pill, color: 'var(--muted)' }}>Ignore</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const pill = { background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8, padding: '7px 11px', fontSize: 12, fontWeight: 700, cursor: 'pointer' };
const rowBtn = { textAlign: 'left', background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8, padding: '9px 11px', fontSize: 13, cursor: 'pointer' };
