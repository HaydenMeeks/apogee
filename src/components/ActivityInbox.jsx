import { useState, useEffect, useCallback } from 'react';
import { loadInboxActivities, assignActivityInDB, dismissActivityInDB, unassignActivityInDB } from '../supabase.js';

// Activities inbox: runs synced from COROS that haven't been matched to a session yet.
// Each card shows the run, then the planned session it would link to (with what was prescribed).
// Nothing links until "Link" is tapped, and every action can be undone.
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

// "55min · 9km" style summary of what was prescribed.
const prescribed = s => (s?.target || '').replace(/^OPTIONAL\s*[—-]\s*/i, '').split('·').slice(0, 2).join('·').trim();

const isTreadmill = s => /treadmill|incline|vest/i.test(`${s.name} ${s.target}`);

// Where an activity falls in the plan, and the best unticked run session to match it to.
export function suggest(activity, plan, completions) {
  const start = new Date(plan.meta.startDate);
  const t = new Date(activity.start_time);
  const local = new Date(t.toLocaleString('en-US', { timeZone: 'Australia/Melbourne' }));
  const dayNo = Math.floor((new Date(local.getFullYear(), local.getMonth(), local.getDate()) - new Date(start.getFullYear(), start.getMonth(), start.getDate())) / 86400000);
  const wk = Math.floor(dayNo / 7), di = ((dayNo % 7) + 7) % 7;
  const week = plan.weeks[wk];
  if (!week) return { wk, di, options: [], best: null, dayOf: () => -1 };
  const layout = daysForWeek(week);
  const dayOf = id => layout.findIndex(ids => ids.includes(id));
  const byId = Object.fromEntries(week.sessions.map(s => [s.id, s]));
  const runs = week.sessions.filter(s => !s.isGym);
  const isOpen = s => !completions[`${wk}_${s.id}`]?.done;
  const indoor = activity.sport_type === 101;
  // Score: same day first, then indoor↔treadmill match, then closest planned km.
  const score = s => {
    let sc = Math.abs((s.km || 0) - (Number(activity.distance_km) || 0));
    if (dayOf(s.id) === di) sc -= 100;
    if (indoor === isTreadmill(s)) sc -= 20;
    return sc;
  };
  const open = runs.filter(isOpen).sort((a, b) => score(a) - score(b));
  // Options in day order so the picker reads like the week.
  const options = [...runs].sort((a, b) => {
    const da = dayOf(a.id), db = dayOf(b.id);
    return (da < 0 ? 9 : da) - (db < 0 ? 9 : db);
  });
  void byId;
  return { wk, di, options, best: open[0] || null, dayOf };
}

export default function ActivityInbox({ onExtra, plan, user, completions, tickSession, untickSession }) {
  const [items, setItems] = useState([]);
  const [choice, setChoice] = useState({});      // activity id -> session id picked
  const [picking, setPicking] = useState(null);  // activity id showing the session list
  const [busy, setBusy] = useState(null);
  const [undo, setUndo] = useState(null);        // { activity, label, kind, wk, sessionId }

  const load = useCallback(async () => {
    if (!user) return;
    const since = new Date(Date.now() - 21 * 86400000).toISOString();
    setItems(await loadInboxActivities(user.id, since));
  }, [user]);

  useEffect(() => { load(); }, [load]);

  // Undo bar disappears after 10s
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 10000);
    return () => clearTimeout(t);
  }, [undo]);

  if (!items.length && !undo) return null;

  const putBack = a => setItems(prev => [...prev, a].sort((x, y) => new Date(x.start_time) - new Date(y.start_time)));

  const link = async (a, wk, session, dayIdx) => {
    setBusy(a.id);
    await tickSession(wk, session.id, {
      time: fmtDuration(a.duration_sec || 0),
      dist: String(Number(a.distance_km).toFixed(2)),
      notes: `From COROS${a.avg_hr ? ` · avg HR ${a.avg_hr}` : ''}`,
    });
    const ok = await assignActivityInDB(user.id, a.id, wk, session.id);
    if (ok) {
      setItems(prev => prev.filter(x => x.id !== a.id));
      setUndo({ activity: a, kind: 'link', wk, sessionId: session.id, label: `Linked to ${dayIdx >= 0 ? DAY_NAMES[dayIdx] + ' · ' : ''}${session.name}` });
    }
    setPicking(null); setBusy(null);
  };

  const markExtra = async (a, wk) => {
    setBusy(a.id);
    if (await assignActivityInDB(user.id, a.id, wk, 'extra')) {
      setItems(prev => prev.filter(x => x.id !== a.id));
      setUndo({ activity: a, kind: 'extra', wk, label: 'Added as an extra session' });
      onExtra && onExtra(wk);
    }
    setBusy(null);
  };

  const ignore = async a => {
    setBusy(a.id);
    if (await dismissActivityInDB(user.id, a.id)) {
      setItems(prev => prev.filter(x => x.id !== a.id));
      setUndo({ activity: a, kind: 'ignore', label: 'Ignored' });
    }
    setBusy(null);
  };

  const doUndo = async () => {
    const u = undo; if (!u) return;
    setUndo(null);
    if (u.kind === 'link') await untickSession(u.wk, u.sessionId); // also returns the run to the inbox
    else await unassignActivityInDB(user.id, u.activity.id);       // clears extra / ignored
    if (u.kind === 'extra') onExtra && onExtra(u.wk);
    putBack(u.activity);
  };

  return (
    <div style={{ background: 'var(--card)', border: '1px solid var(--green)', borderRadius: 13, padding: 12, margin: '0 12px 12px' }}>
      <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 10, fontWeight: 700, letterSpacing: 1.5, color: 'var(--muted)', marginBottom: 8 }}>
        NEW FROM COROS · {items.length}
      </div>

      {undo && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 9, padding: '8px 10px', marginBottom: 10 }}>
          <span style={{ flex: 1, fontSize: 13, color: 'var(--text)' }}>{undo.label}</span>
          <button onClick={doUndo} style={{ all: 'unset', cursor: 'pointer', fontSize: 13, fontWeight: 800, color: 'var(--green)' }}>UNDO</button>
        </div>
      )}

      <div style={{ display: 'grid', gap: 12 }}>
        {items.map(a => {
          const { wk, options, best, dayOf } = suggest(a, plan, completions);
          const when = new Date(a.start_time).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Australia/Melbourne' });
          const at = new Date(a.start_time).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Melbourne' });
          const chosenId = choice[a.id] || best?.id;
          const chosen = options.find(s => s.id === chosenId) || null;
          const inPlan = !!plan.weeks[wk];
          return (
            <div key={a.id} style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
              {/* The run */}
              <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 10, fontWeight: 700, letterSpacing: 1.5, color: 'var(--muted)' }}>
                COROS RUN · {when.toUpperCase()} · {at}
              </div>
              <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--text)', marginTop: 2 }}>
                {Number(a.distance_km).toFixed(1)}km · {fmtDuration(a.duration_sec || 0)}
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 1 }}>
                {a.name || 'Run'}{a.avg_hr ? ` · avg HR ${a.avg_hr}` : ''}{inPlan ? ` · week ${wk + 1}` : ' · outside the plan'}
              </div>

              {/* What it would link to */}
              {inPlan && (
                <div style={{ marginTop: 8, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: '8px 10px' }}>
                  <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 9, fontWeight: 700, letterSpacing: 1.5, color: 'var(--muted)' }}>
                    {chosen ? (choice[a.id] ? 'LINK TO' : 'SUGGESTED MATCH') : 'NO OPEN SESSION'}
                  </div>
                  {chosen && (
                    <>
                      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)', marginTop: 2 }}>
                        {dayOf(chosen.id) >= 0 ? `${DAY_NAMES[dayOf(chosen.id)]} · ` : 'Unassigned · '}{chosen.name}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 1 }}>Prescribed: {prescribed(chosen) || '—'}</div>
                    </>
                  )}
                </div>
              )}

              {/* Session picker */}
              {picking === a.id && (
                <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
                  {options.map(s => {
                    const done = completions[`${wk}_${s.id}`]?.done;
                    const d = dayOf(s.id);
                    const sel = s.id === chosenId;
                    return (
                      <button key={s.id} disabled={done} onClick={() => { setChoice(c => ({ ...c, [a.id]: s.id })); setPicking(null); }}
                        style={{ ...rowBtn, borderColor: sel ? 'var(--green)' : 'var(--border)', opacity: done ? 0.4 : 1, cursor: done ? 'default' : 'pointer' }}>
                        <div style={{ fontWeight: 700 }}>{d >= 0 ? `${DAY_NAMES[d]} · ` : 'Unassigned · '}{s.name}{done ? ' · already done' : ''}</div>
                        <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 1 }}>{prescribed(s) || '—'}</div>
                      </button>
                    );
                  })}
                  <button onClick={() => setPicking(null)} style={{ all: 'unset', cursor: 'pointer', fontSize: 12, color: 'var(--muted)', padding: '4px 2px' }}>Cancel</button>
                </div>
              )}

              {/* Actions */}
              {picking !== a.id && (
                <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                  {chosen && (
                    <button disabled={busy === a.id} onClick={() => link(a, wk, chosen, dayOf(chosen.id))}
                      style={{ ...pill, background: 'var(--green)', color: '#0A0A0A', borderColor: 'var(--green)' }}>Link</button>
                  )}
                  {options.length > 0 && <button onClick={() => setPicking(a.id)} style={pill}>Change</button>}
                  {inPlan && <button disabled={busy === a.id} onClick={() => markExtra(a, wk)} style={pill}>+ Extra</button>}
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

const pill = { background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 13px', fontSize: 13, fontWeight: 700, cursor: 'pointer' };
const rowBtn = { textAlign: 'left', background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8, padding: '9px 11px', fontSize: 13 };
