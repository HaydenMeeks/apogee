import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { saveExerciseHistoryToDB, loadExerciseHistoryFromDB } from '../supabase.js';
import { sessionMode, suggestLoad, topReps } from '../progression.js';

export default function WorkoutModal({ session, wkIdx, gymLog, onClose, onComplete, onSaveLog, user }) {
  const s = session.gymSession;
  const exercises = s.exercises || [];
  const isME = s.type === 'ME_JOHNSTON';

  const [logs, setLogs] = useState(() =>
    Object.fromEntries(exercises.map((ex, i) => [
      i,
      Array.from({ length: ex.sets }, () => ({
        // Prefill the top of the range ("8-10" → "10") so an unedited set logs a real number.
        reps: topReps(ex.reps) != null ? String(topReps(ex.reps)) : (typeof ex.reps === 'string' ? ex.reps.split(' ')[0] : String(ex.reps)),
        kg: '',
        done: false,
      }))
    ]))
  );

  const [activeGroup, setActiveGroup] = useState(0);
  const [restTimer, setRestTimer] = useState(null);
  const [restTotal, setRestTotal] = useState(null);
  const [restActive, setRestActive] = useState(false);
  const restEndTime = useRef(null);
  const [historyEx, setHistoryEx] = useState(null);
  const [showVideo, setShowVideo] = useState(null); // exercise index whose demo is open
  const [showSummary, setShowSummary] = useState(false);
  const [showIncompletePrompt, setShowIncompletePrompt] = useState(false);
  const [historyData, setHistoryData] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const timerRef = useRef(null);
  const [activeField, setActiveField] = useState(null); // { exIdx, setIdx, field: 'reps'|'kg' }

  // ── LOAD SUGGESTIONS (from your last session of each lift) ────────────────
  // Pre-fills empty weight boxes; anything you've already typed is left alone.
  const [suggestions, setSuggestions] = useState({});
  useEffect(() => {
    if (!user || isME) return;
    const mode = sessionMode(session.name);
    if (mode === 'none') return;
    let cancelled = false;
    (async () => {
      const found = {};
      for (let i = 0; i < exercises.length; i++) {
        const ex = exercises[i];
        if (!ex?.name || /warm-up/i.test(ex.name)) continue;
        const hist = await loadExerciseHistoryFromDB(user.id, ex.name, 1);
        const sug = suggestLoad(ex, hist[0], mode);
        if (sug) found[i] = sug;
      }
      if (cancelled) return;
      setSuggestions(found);
      setLogs(prev => {
        const next = { ...prev };
        Object.entries(found).forEach(([i, sug]) => {
          next[i] = prev[i].map(l => (l.kg === '' && !l.done ? { ...l, kg: String(sug.kg) } : l));
        });
        return next;
      });
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id, user]);

  // ── WAKE LOCK ────────────────────────────────────────────────────────────
  const wakeLockRef = useRef(null);
  useEffect(() => {
    async function acquire() {
      try {
        if ('wakeLock' in navigator) wakeLockRef.current = await navigator.wakeLock.request('screen');
      } catch(e) {}
    }
    acquire();
    function onVisible() { if (document.visibilityState === 'visible') acquire(); }
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      wakeLockRef.current?.release().catch(() => {});
    };
  }, []);

  // ── REST TIMER — wall clock based ────────────────────────────────────────
  useEffect(() => {
    if (!restActive || restTimer === null) return;
    if (restTimer <= 0) { setRestActive(false); return; }
    const nextTick = Math.max(0, ((restEndTime.current - Date.now()) % 1000) || 1000);
    timerRef.current = setTimeout(() => {
      setRestTimer(Math.max(0, Math.round((restEndTime.current - Date.now()) / 1000)));
    }, nextTick);
    return () => clearTimeout(timerRef.current);
  }, [restActive, restTimer]);

  // Reads "90sec", "2min", "1.5 min", "2-3min" (uses the top of a range), "60sec (superset)".
  // Returns null for "—" so warm-ups don't start a timer.
  function parseRestSecs(v) {
    if (typeof v === 'number') return v;
    const s = String(v || '').toLowerCase();
    const m = s.match(/(\d+(?:\.\d+)?)\s*(?:[-–]\s*(\d+(?:\.\d+)?))?\s*(min|m\b|sec|s\b)?/);
    if (!m) return null;
    const n = parseFloat(m[2] || m[1]);
    const unit = m[3] || '';
    if (unit.startsWith('m')) return Math.round(n * 60);
    if (unit.startsWith('s')) return Math.round(n);
    return n <= 10 ? Math.round(n * 60) : Math.round(n); // bare number: small = minutes
  }

  function startRest(seconds) {
    const secs = parseRestSecs(seconds);
    if (!secs) return;
    restEndTime.current = Date.now() + secs * 1000;
    setRestTimer(secs);
    setRestTotal(secs);
    setRestActive(true);
  }

  function stopRest() {
    setRestActive(false); setRestTimer(null);
    setRestTotal(null); restEndTime.current = null;
  }

  // ── EXERCISE HISTORY ─────────────────────────────────────────────────────
  async function openHistory(exName) {
    setHistoryEx(exName);
    setHistoryData([]);
    setHistoryLoading(true);
    if (user) {
      const data = await loadExerciseHistoryFromDB(user.id, exName, 3);
      setHistoryData(data);
    }
    setHistoryLoading(false);
  }

  // ── COMPLETE WORKOUT ─────────────────────────────────────────────────────
  const completingRef = useRef(false);
  async function handleComplete() {
    if (completingRef.current) return; // stops a double tap saving everything twice
    completingRef.current = true;
    if (user) {
      for (let i = 0; i < exercises.length; i++) {
        const doneSets = logs[i].filter(l => l.done);
        if (doneSets.length > 0) {
          await saveExerciseHistoryToDB(
            user.id, exercises[i].name,
            doneSets.map((l, si) => ({ set: si+1, reps: l.reps, kg: l.kg || 'BW' })),
            wkIdx, session.id
          );
        }
      }
    }
    setShowSummary(true);
  }

  function finishWorkout() { setShowSummary(false); onComplete(logs); }

  // ── GROUPS: supersets and circuits share one page ──────────────────────
  // Consecutive exercises marked "superset" (in rest, or ex.superset) form one group.
  // A Johnston ME session is one circuit: all exercises back-to-back, rest between rounds.
  const groups = (() => {
    if (isME) return [exercises.map((_, i) => i)];
    const out = [];
    exercises.forEach((e, i) => {
      const ss = e.superset || (/superset/i.test(String(e.rest || '')) ? '_ss' : null);
      const prev = out[out.length - 1];
      const prevEx = prev ? exercises[prev[prev.length - 1]] : null;
      const prevSs = prevEx ? (prevEx.superset || (/superset/i.test(String(prevEx.rest || '')) ? '_ss' : null)) : null;
      if (ss && prev && prevSs === ss) prev.push(i); else out.push([i]);
    });
    return out;
  })();
  const group = groups[activeGroup] || [0];
  const isGroup = group.length > 1;
  const LETTERS = 'ABCDEFGHIJ';
  // Supersets are lettered in order (A, B…), exercises within them numbered (A1, A2).
  const ssLetter = gi => LETTERS[groups.slice(0, gi).filter(g => g.length > 1).length] || '';
  const labelOf = exIdx => {
    const gi = groups.findIndex(g => g.includes(exIdx));
    const g = groups[gi];
    return g && g.length > 1 ? `${ssLetter(gi)}${g.indexOf(exIdx) + 1}` : '';
  };
  const groupRest = g => exercises[g[g.length - 1]]?.rest || '90sec';

  function goToGroup(gi) { setActiveGroup(gi); setShowVideo(null); setActiveField(null); }

  // ── KEYPAD HELPERS ───────────────────────────────────────────────────────
  const activeValue = activeField ? (logs[activeField.exIdx]?.[activeField.setIdx]?.[activeField.field] ?? '') : '';

  function handleKeypadChange(val) {
    if (!activeField) return;
    updateSet(activeField.exIdx, activeField.setIdx, activeField.field, val);
  }

  function handleKeypadPress(key) {
    const current = String(activeValue);
    const allowDecimal = activeField?.field === 'kg';
    if (key === '⌫') { handleKeypadChange(current.slice(0, -1) || ''); }
    else if (key === '.') { if (allowDecimal && !current.includes('.')) handleKeypadChange(current + '.'); }
    else if (key === '+') {
      const n = parseFloat(current) || 0;
      handleKeypadChange(String(Math.round((n + (allowDecimal ? 2.5 : 1)) * 10) / 10));
    } else if (key === '−') {
      const n = parseFloat(current) || 0;
      handleKeypadChange(String(Math.max(0, Math.round((n - (allowDecimal ? 2.5 : 1)) * 10) / 10)));
    } else {
      handleKeypadChange(current === '' || current === '0' ? key : current + key);
    }
  }

  // Field order on the page: round by round, each exercise in the group, reps then kg.
  function pageFields() {
    const fields = [];
    const rounds = Math.max(...group.map(i => (logs[i] || []).length));
    for (let r = 0; r < rounds; r++) {
      group.forEach(i => {
        if ((logs[i] || [])[r]) {
          fields.push({ exIdx: i, setIdx: r, field: 'reps' });
          fields.push({ exIdx: i, setIdx: r, field: 'kg' });
        }
      });
    }
    return fields;
  }
  const sameField = (a, b) => a && b && a.exIdx === b.exIdx && a.setIdx === b.setIdx && a.field === b.field;

  function handleKeypadNext() {
    if (!activeField) return;
    const fields = pageFields();
    const idx = fields.findIndex(f => sameField(f, activeField));
    setActiveField(idx < fields.length - 1 ? fields[idx + 1] : null);
  }

  function isLastField() {
    if (!activeField) return false;
    const fields = pageFields();
    return fields.findIndex(f => sameField(f, activeField)) === fields.length - 1;
  }
  const allDone = exercises.every((_, i) => logs[i]?.every(l => l.done));

  // Editing a set carries the value down to every later set of the same exercise that
  // still matches the old value (or is empty) and isn't ticked. It stops at the first
  // set you've changed yourself, so a drop set or a heavier last set is never overwritten.
  function updateSet(exIdx, setIdx, field, val) {
    setLogs(prev => {
      const exLogs = prev[exIdx];
      const oldVal = exLogs[setIdx][field];
      let carrying = true;
      return {
        ...prev,
        [exIdx]: exLogs.map((l, si) => {
          if (si < setIdx) return l;
          if (si === setIdx) return { ...l, [field]: val };
          if (carrying && !l.done && (l[field] === oldVal || l[field] === '')) return { ...l, [field]: val };
          carrying = false;
          return l;
        })
      };
    });
  }

  // Ticking a set: single exercise → rest straight away.
  // Superset/circuit → rest only once every exercise in that round is ticked.
  function tickSet(exIdx, setIdx) {
    const wasDone = logs[exIdx][setIdx].done;
    const next = { ...logs, [exIdx]: logs[exIdx].map((l, si) => si === setIdx ? { ...l, done: !l.done } : l) };
    setLogs(next);
    if (wasDone) return;
    const g = groups.find(gr => gr.includes(exIdx)) || [exIdx];
    if (g.length === 1) { if (exercises[exIdx]?.rest) startRest(exercises[exIdx].rest); return; }
    const roundDone = g.every(i => !next[i]?.[setIdx] || next[i][setIdx].done);
    if (roundDone) startRest(groupRest(g));
  }

  // ── REST TIMER FULL SCREEN ───────────────────────────────────────────────
  const progress = restTotal > 0 ? restTimer / restTotal : 0;
  const isAlmostDone = restTimer !== null && restTimer <= 5;
  const timerBg = isAlmostDone ? '#EF4444' : '#00C46A';

  const RestScreen = restActive && restTotal > 0 && (
    <div
      onClick={stopRest}
      style={{
        position: 'absolute', inset: 0, zIndex: 50,
        overflow: 'hidden', cursor: 'pointer',
      }}
    >
      {/* Draining green/red fill — full screen, shrinks top to bottom */}
      <div style={{
        position: 'absolute', top: 0, left: 0, right: 0,
        height: `${progress * 100}%`,
        background: timerBg,
        transition: 'height 1s linear, background 0.4s',
      }}/>
      {/* Dark backdrop below the fill */}
      <div style={{
        position: 'absolute', inset: 0,
        background: 'rgba(10,10,10,0.92)',
        zIndex: -1,
      }}/>

      {/* Content — centered */}
      <div style={{
        position: 'absolute', inset: 0,
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
        gap: 16,
      }}>
        <div style={{
          fontFamily: 'Exo 2, sans-serif', fontSize: 11,
          color: 'rgba(255,255,255,0.5)', letterSpacing: 4,
        }}>
          REST
        </div>
        <div style={{
          fontFamily: 'Archivo Black, sans-serif',
          fontSize: 96, lineHeight: 1,
          color: '#fff',
          textShadow: '0 2px 24px rgba(0,0,0,0.4)',
          transition: 'color 0.3s',
        }}>
          {restTimer}
        </div>
        <div style={{
          fontFamily: 'Exo 2, sans-serif', fontSize: 11,
          color: 'rgba(255,255,255,0.4)', letterSpacing: 2,
        }}>
          TAP ANYWHERE TO SKIP
        </div>
        <button
          onClick={e => { e.stopPropagation(); stopRest(); }}
          style={{
            marginTop: 8,
            background: 'rgba(255,255,255,0.12)',
            border: '1px solid rgba(255,255,255,0.2)',
            borderRadius: 12, padding: '10px 28px',
            color: '#fff', fontFamily: 'Exo 2, sans-serif',
            fontSize: 11, letterSpacing: 2, cursor: 'pointer',
          }}
        >
          SKIP
        </button>
      </div>
    </div>
  );

  const modal = (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 200,
      background: 'var(--bg)', display: 'flex', flexDirection: 'column', overflow: 'hidden',
    }}>
      {/* ── HEADER ── */}
      <div style={{
        flexShrink: 0, padding: '14px 16px',
        paddingTop: 'calc(14px + env(safe-area-inset-top, 0px))',
        background: 'var(--surface)', borderBottom: '1px solid var(--border)',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      }}>
        <div>
          <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 10, color: 'var(--green)', letterSpacing: 3 }}>
            {isME ? `ME · WO${s.meWorkoutNumber} · ${s.vest}` : 'STRENGTH SESSION'}
          </div>
          <div style={{ fontFamily: 'Archivo Black, sans-serif', fontSize: 18, color: 'var(--text)', marginTop: 2 }}>
            {session.name}
          </div>
        </div>
        <button onClick={onClose} style={{
          width: 44, height: 44, borderRadius: '50%', background: 'var(--card)',
          border: '1px solid var(--border)', color: 'var(--text)', fontSize: 18,
          display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
        }}>✕</button>
      </div>

      {/* ── GROUP NAV PILLS ── */}
      <div style={{
        flexShrink: 0, display: 'flex', gap: 6, padding: '10px 16px',
        overflowX: 'auto', scrollbarWidth: 'none',
        background: 'var(--surface)', borderBottom: '1px solid var(--border)',
      }}>
        {groups.map((g, gi) => {
          const done = g.every(i => logs[i]?.every(l => l.done));
          const partial = !done && g.some(i => logs[i]?.some(l => l.done));
          const on = gi === activeGroup;
          return (
            <button key={gi} onClick={() => goToGroup(gi)} style={{
              flexShrink: 0, padding: '5px 10px', borderRadius: 20,
              border: `1px solid ${on ? 'var(--green)' : 'var(--border)'}`,
              background: done ? 'var(--green)' : on ? 'rgba(0,196,106,0.15)' : 'var(--card)',
              color: done ? '#0A0A0A' : on ? 'var(--green)' : 'var(--muted)',
              fontFamily: 'Exo 2, sans-serif', fontSize: 10, letterSpacing: 1,
              cursor: 'pointer', fontWeight: 700,
            }}>
              {done ? '✓' : partial ? '…' : g.length > 1 ? (isME ? 'CIRCUIT' : `${ssLetter(gi)}1+${ssLetter(gi)}2`) : String(gi + 1).padStart(2, '0')}
            </button>
          );
        })}
      </div>

      {/* ── ACTIVE PAGE ── */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px 24px', paddingBottom: activeField ? '320px' : '24px' }}>

        {isGroup && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <span style={{ background: 'var(--green)', color: '#0A0A0A', borderRadius: 5, padding: '2px 8px', fontFamily: 'Exo 2, sans-serif', fontSize: 10, fontWeight: 800, letterSpacing: 2 }}>
              {isME ? 'CIRCUIT' : 'SUPERSET'}
            </span>
            <span style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 11, color: 'var(--muted)' }}>
              {isME ? 'All exercises back-to-back' : 'Alternate'} · rest {String(groupRest(group)).replace(/\s*\(superset\)/i, '')} after each round
            </span>
          </div>
        )}

        {/* Exercise headers (one per exercise on this page) */}
        {group.map(i => {
          const e = exercises[i];
          const videoId = e?.videoUrl?.match(/[?&]v=([^&]+)|youtu\.be\/([^?&]+)/)?.slice(1).find(Boolean);
          const lbl = labelOf(i);
          return (
            <div key={i} style={{ marginBottom: isGroup ? 12 : 4, ...(isGroup ? { background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px' } : {}) }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontFamily: 'Archivo Black, sans-serif', fontSize: isGroup ? 16 : 20, color: 'var(--text)', lineHeight: 1.2 }}>
                    {lbl && <span style={{ color: 'var(--green)', marginRight: 6 }}>{lbl}</span>}{e?.name}
                  </div>
                  <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 10, color: 'var(--green)', marginTop: 3 }}>
                    {isME
                      ? `${e?.sets} rounds · ${e?.reps}`
                      : `${e?.sets} × ${e?.reps}${e?.rpe && e.rpe !== '—' ? ` · RPE ${e.rpe}` : ''}${isGroup ? '' : ` · rest ${e?.rest}`}`}
                  </div>
                  {suggestions[i] && (
                    <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 5 }}>
                      {suggestions[i].note} → <b style={{ color: 'var(--text)' }}>{suggestions[i].kg}kg today</b>
                    </div>
                  )}
                </div>
                <button onClick={() => openHistory(e?.name)} style={{
                  width: 36, height: 36, borderRadius: 8, flexShrink: 0, marginLeft: 8,
                  background: 'var(--surface)', border: '1px solid var(--border)',
                  color: 'var(--muted)', fontSize: 14, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>📋</button>
              </div>

              {videoId && (
                <div style={{ marginTop: 8 }}>
                  <button onClick={() => setShowVideo(v => v === i ? null : i)} style={{
                    display: 'inline-flex', alignItems: 'center', gap: 6,
                    background: showVideo === i ? 'rgba(0,196,106,0.15)' : 'var(--surface)',
                    border: `1px solid ${showVideo === i ? 'var(--green)' : 'var(--border)'}`,
                    borderRadius: 8, padding: '6px 12px',
                    color: showVideo === i ? 'var(--green)' : 'var(--muted)',
                    fontFamily: 'Exo 2, sans-serif', fontSize: 10, letterSpacing: 1, cursor: 'pointer',
                  }}>
                    {showVideo === i ? '▼ HIDE VIDEO' : '▶ WATCH DEMO'}
                  </button>
                  {showVideo === i && (
                    <div style={{ position: 'relative', width: '100%', paddingBottom: '56.25%', borderRadius: 10, overflow: 'hidden', marginTop: 8, background: '#000' }}>
                      <iframe
                        src={`https://www.youtube.com/embed/${videoId}?playsinline=1&rel=0&modestbranding=1&autoplay=1`}
                        style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', border: 'none' }}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen title={e.name}
                      />
                    </div>
                  )}
                </div>
              )}

              {e?.coaching && (
                isGroup ? (
                  <div style={{ fontSize: 12, color: 'var(--text2)', lineHeight: 1.5, marginTop: 8 }}>{e.coaching}</div>
                ) : (
                  <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, margin: '12px 0 10px', overflow: 'hidden' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px', background: 'rgba(0,196,106,0.08)', borderBottom: '1px solid rgba(0,196,106,0.12)' }}>
                      <span style={{ fontFamily: 'Exo 2, sans-serif', fontWeight: 700, fontSize: 10, color: 'var(--green)', letterSpacing: 3 }}>COACH</span>
                      <div style={{ width: 4, height: 4, borderRadius: '50%', background: 'var(--green)', opacity: 0.4 }}/>
                      <span style={{ fontFamily: 'Exo 2, sans-serif', fontWeight: 600, fontSize: 10, color: 'rgba(0,196,106,0.5)', letterSpacing: 2 }}>CUE</span>
                    </div>
                    <div style={{ padding: '10px 12px', fontSize: 13, color: 'var(--text2)', lineHeight: 1.6 }}>{e.coaching}</div>
                  </div>
                )
              )}
            </div>
          );
        })}

        {/* Sets — round by round. A superset shows A1 then A2 inside each round. */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {Array.from({ length: Math.max(...group.map(i => (logs[i] || []).length)) }, (_, r) => (
            <div key={r} style={isGroup ? { border: '1px solid var(--border)', borderRadius: 12, padding: 8, display: 'flex', flexDirection: 'column', gap: 6 } : { display: 'contents' }}>
              {isGroup && (
                <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 10, color: group.every(i => !logs[i]?.[r] || logs[i][r].done) ? 'var(--green)' : 'var(--muted)', letterSpacing: 2, padding: '0 4px' }}>
                  ROUND {r + 1}{group.every(i => !logs[i]?.[r] || logs[i][r].done) ? ' ✓' : ''}
                </div>
              )}
              {group.map(i => {
                const l = logs[i]?.[r];
                if (!l) return null;
                const e = exercises[i];
                const lbl = labelOf(i);
                if (isME) return (
                  <button key={i} onClick={() => tickSet(i, r)} style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    background: l.done ? 'rgba(0,196,106,0.12)' : 'var(--card)',
                    border: `2px solid ${l.done ? 'var(--green)' : 'var(--border)'}`,
                    borderRadius: 10, padding: '11px 12px', cursor: 'pointer', width: '100%', textAlign: 'left',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{
                        width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
                        background: l.done ? 'var(--green)' : 'var(--surface)', border: `2px solid ${l.done ? 'var(--green)' : 'var(--border)'}`,
                        display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, color: l.done ? '#0A0A0A' : 'var(--muted)',
                      }}>{l.done ? '✓' : lbl.slice(1) || r + 1}</div>
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 700, color: l.done ? 'var(--green)' : 'var(--text)' }}>{e.name}</div>
                        <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 10, color: 'var(--muted)', marginTop: 2 }}>{e.reps}</div>
                      </div>
                    </div>
                  </button>
                );
                const on = f => activeField && activeField.exIdx === i && activeField.setIdx === r && activeField.field === f;
                return (
                  <div key={i} style={{
                    display: 'grid', gridTemplateColumns: '40px 1fr 1fr 44px',
                    gap: 8, alignItems: 'center',
                    background: l.done ? 'rgba(0,196,106,0.08)' : 'var(--card)',
                    border: `1px solid ${l.done ? 'rgba(0,196,106,0.3)' : 'var(--border)'}`,
                    borderRadius: 10, padding: '10px 12px', transition: 'background 0.2s',
                  }}>
                    <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 10, color: lbl ? 'var(--green)' : 'var(--muted)', textAlign: 'center', lineHeight: 1.3, fontWeight: lbl ? 800 : 400 }}>
                      {lbl ? <>{lbl}<br/><span style={{ color: 'var(--muted)', fontWeight: 400 }}>{e.name.split(' ').slice(-1)[0]}</span></> : <>Set<br/>{r + 1}</>}
                    </div>
                    <div>
                      <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 10, color: 'var(--muted)', marginBottom: 3 }}>REPS</div>
                      <button onClick={() => setActiveField({ exIdx: i, setIdx: r, field: 'reps' })} style={{
                        width: '100%', minHeight: 40,
                        background: on('reps') ? 'rgba(0,196,106,0.12)' : 'var(--surface)',
                        border: `1px solid ${on('reps') ? 'var(--green)' : 'var(--border)'}`,
                        borderRadius: 6, color: l.reps ? 'var(--text)' : 'var(--muted)',
                        fontSize: 15, fontFamily: 'Exo 2, sans-serif', padding: '6px 8px', textAlign: 'center', cursor: 'pointer',
                      }}>{l.reps || '—'}</button>
                    </div>
                    <div>
                      <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 10, color: 'var(--muted)', marginBottom: 3 }}>KG</div>
                      <button onClick={() => setActiveField({ exIdx: i, setIdx: r, field: 'kg' })} style={{
                        width: '100%', minHeight: 40,
                        background: on('kg') ? 'rgba(0,196,106,0.12)' : 'var(--surface)',
                        border: `1px solid ${on('kg') ? 'var(--green)' : 'var(--border)'}`,
                        borderRadius: 6, color: l.kg ? 'var(--text)' : 'var(--muted)',
                        fontSize: 15, fontFamily: 'Exo 2, sans-serif', padding: '6px 8px', textAlign: 'center', cursor: 'pointer',
                      }}>{l.kg || '—'}</button>
                    </div>
                    <button onClick={() => tickSet(i, r)} style={{
                      width: 44, height: 44, borderRadius: 10,
                      background: l.done ? 'var(--green)' : 'var(--surface)',
                      border: `2px solid ${l.done ? 'var(--green)' : 'var(--border)'}`,
                      color: l.done ? '#0A0A0A' : 'var(--muted)',
                      fontSize: 16, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}>✓</button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {/* Manual rest button */}
        {!restActive && (
          <button onClick={() => startRest(groupRest(group))} style={{
            marginTop: 14, width: '100%', background: 'var(--card)',
            border: '1px solid var(--border)', borderRadius: 10, padding: '10px',
            color: 'var(--muted)', fontFamily: 'Exo 2, sans-serif', fontSize: 10,
            letterSpacing: 1, cursor: 'pointer',
          }}>
            START REST TIMER · {String(groupRest(group)).replace(/\s*\(superset\)/i, '')}
          </button>
        )}
      </div>


      {/* ── FOOTER CTA ── */}
      <div style={{
        flexShrink: 0, padding: '12px 16px',
        paddingBottom: 'calc(12px + env(safe-area-inset-bottom, 8px))',
        background: 'var(--bg)', borderTop: '1px solid var(--border)', display: 'flex', gap: 8,
      }}>
        {activeGroup < groups.length - 1 && (
          <button onClick={() => goToGroup(activeGroup+1)} style={{
            flex: 1, background: 'var(--card)', border: '1px solid var(--border)',
            borderRadius: 13, padding: 16, color: 'var(--text)', fontSize: 14,
            fontWeight: 600, cursor: 'pointer',
          }}>Next →</button>
        )}
        <button onClick={() => allDone ? handleComplete() : setShowIncompletePrompt(true)} style={{
          flex: 2, background: allDone ? 'var(--green)' : 'var(--card)',
          border: allDone ? 'none' : '1px solid var(--border)',
          borderRadius: 13, padding: 17, color: allDone ? '#0A0A0A' : 'var(--text)',
          fontSize: 15, fontWeight: 800, cursor: 'pointer', transition: 'background 0.3s',
        }}>
          {allDone ? 'Complete ✓' : `Finish (${exercises.filter((_,i) => logs[i]?.every(l => l.done)).length}/${exercises.length})`}
        </button>
      </div>

      {/* ── CUSTOM NUMERIC KEYPAD ── */}
      {activeField && (
        <div style={{
          position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 60,
          background: 'var(--surface)', borderTop: '1px solid var(--border)',
          padding: '10px 12px',
          paddingBottom: 'calc(10px + env(safe-area-inset-bottom, 0px))',
        }}>
          {/* Label + current value */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, padding: '0 4px' }}>
            <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 11, color: 'var(--green)', letterSpacing: 2 }}>
              {labelOf(activeField.exIdx) ? `${labelOf(activeField.exIdx)} · ` : ''}SET {activeField.setIdx + 1} · {activeField.field.toUpperCase()}
            </div>
            <div style={{ fontFamily: 'Archivo Black, sans-serif', fontSize: 28, color: activeValue ? 'var(--text)' : 'var(--muted)' }}>
              {activeValue || '—'}
            </div>
          </div>
          {/* Row 1: 1 2 3 ⌫ */}
          {[['1','2','3','⌫'],['4','5','6','−'],['7','8','9','+']].map((row, ri) => (
            <div key={ri} style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 6, marginBottom: 6 }}>
              {row.map(k => (
                <button key={k} onClick={() => handleKeypadPress(k)} style={{
                  height: 50, borderRadius: 10, border: 'none', cursor: 'pointer',
                  background: k === '⌫' ? 'var(--card2)' : (k === '+' || k === '−') ? 'var(--card)' : 'var(--card)',
                  color: 'var(--text)',
                  fontSize: k === '⌫' || k === '+' || k === '−' ? 18 : 20,
                  fontFamily: 'Archivo Black, sans-serif',
                  WebkitTapHighlightColor: 'transparent',
                }}>{k}</button>
              ))}
            </div>
          ))}
          {/* Row 4: . 0 Next/Done */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr', gap: 6 }}>
            <button onClick={() => handleKeypadPress('.')} style={{
              height: 50, borderRadius: 10, border: 'none', cursor: 'pointer',
              background: 'var(--card)', color: activeField?.field === 'kg' ? 'var(--text)' : 'var(--muted)',
              fontSize: 20, fontFamily: 'Archivo Black, sans-serif',
              opacity: activeField?.field === 'kg' ? 1 : 0.3,
              WebkitTapHighlightColor: 'transparent',
            }}>.</button>
            <button onClick={() => handleKeypadPress('0')} style={{
              height: 50, borderRadius: 10, border: 'none', cursor: 'pointer',
              background: 'var(--card)', color: 'var(--text)',
              fontSize: 20, fontFamily: 'Archivo Black, sans-serif',
              WebkitTapHighlightColor: 'transparent',
            }}>0</button>
            <button onClick={isLastField() ? () => setActiveField(null) : handleKeypadNext} style={{
              height: 50, borderRadius: 10, border: 'none', cursor: 'pointer',
              background: 'var(--green)', color: '#0A0A0A',
              fontSize: 13, fontFamily: 'Exo 2, sans-serif', fontWeight: 800, letterSpacing: 1,
              WebkitTapHighlightColor: 'transparent',
            }}>{isLastField() ? 'DONE ✓' : 'NEXT →'}</button>
          </div>
        </div>
      )}

      {/* ── FULL SCREEN REST TIMER ── */}
      {RestScreen}

      {/* ── COMPLETION SUMMARY ── */}
      {showSummary && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 20,
          background: 'var(--bg)', display: 'flex', flexDirection: 'column', overflow: 'hidden',
        }}>
          <div style={{
            flexShrink: 0, padding: '20px 16px',
            paddingTop: 'calc(20px + env(safe-area-inset-top, 0px))',
            background: 'var(--surface)', borderBottom: '1px solid var(--border)', textAlign: 'center',
          }}>
            <div style={{ fontSize: 40, marginBottom: 8 }}>🏋️</div>
            <div style={{ fontFamily: 'Archivo Black, sans-serif', fontSize: 22, color: 'var(--green)' }}>Workout Complete</div>
            <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 10, color: 'var(--muted)', marginTop: 4, letterSpacing: 2 }}>
              {session.name.toUpperCase()}
            </div>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '16px 16px 24px' }}>
            {exercises.map((ex, i) => {
              const doneSets = (logs[i]||[]).filter(l => l.done);
              if (!doneSets.length) return null;
              const bestKg = doneSets.map(l => parseFloat(l.kg)||0).filter(Boolean);
              const bestSet = bestKg.length ? doneSets[bestKg.indexOf(Math.max(...bestKg))] : doneSets[doneSets.length-1];
              return (
                <div key={i} style={{
                  background: 'var(--card)', border: '1px solid var(--border)',
                  borderRadius: 12, padding: '12px 14px', marginBottom: 10,
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
                    <div style={{ fontFamily: 'Archivo Black, sans-serif', fontSize: 15, color: 'var(--text)', flex: 1 }}>{ex.name}</div>
                    <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 10, color: 'var(--muted)', letterSpacing: 1, marginLeft: 8 }}>{doneSets.length} sets</div>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: isME ? 0 : 6 }}>
                    {doneSets.map((l, si) => (
                      <div key={si} style={{
                        background: 'var(--surface)', borderRadius: 6, padding: '4px 8px',
                        fontFamily: 'Exo 2, sans-serif', fontSize: 10, color: 'var(--text)',
                      }}>
                        <span style={{ color: 'var(--muted)', fontSize: 10 }}>S{si+1} </span>
                        {isME
                          ? <span style={{ color: 'var(--green)' }}>{l.reps}</span>
                          : <><span style={{ color: 'var(--green)', fontWeight: 700 }}>{l.reps}</span><span style={{ color: 'var(--muted)' }}> × </span><span style={{ fontWeight: 700 }}>{l.kg||'BW'}</span></>
                        }
                      </div>
                    ))}
                  </div>
                  {!isME && bestSet && parseFloat(bestSet.kg) > 0 && (
                    <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 10, color: 'var(--green)', letterSpacing: 1 }}>
                      BEST: {bestSet.reps} reps × {bestSet.kg}kg
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div style={{
            flexShrink: 0, padding: '12px 16px',
            paddingBottom: 'calc(12px + env(safe-area-inset-bottom, 8px))',
            background: 'var(--bg)', borderTop: '1px solid var(--border)',
          }}>
            <button onClick={finishWorkout} style={{
              width: '100%', background: 'var(--green)', color: '#0A0A0A',
              border: 'none', borderRadius: 13, padding: 17, fontSize: 16, fontWeight: 800, cursor: 'pointer',
            }}>Done ✓</button>
          </div>
        </div>
      )}

      {/* ── INCOMPLETE PROMPT ── */}
      {showIncompletePrompt && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 15,
          background: 'rgba(0,0,0,0.7)', display: 'flex',
          alignItems: 'flex-end', backdropFilter: 'blur(4px)',
        }}>
          <div style={{
            width: '100%', background: 'var(--card)', borderRadius: '20px 20px 0 0',
            padding: '20px 16px', paddingBottom: 'calc(20px + env(safe-area-inset-bottom, 0px))',
          }}>
            <div style={{ fontFamily: 'Archivo Black, sans-serif', fontSize: 18, color: 'var(--text)', marginBottom: 6 }}>Finish early?</div>
            <div style={{ fontSize: 13, color: 'var(--text2)', lineHeight: 1.5, marginBottom: 14 }}>The following exercises are incomplete:</div>
            <div style={{ marginBottom: 16 }}>
              {exercises.map((ex, i) => {
                const done = logs[i]?.every(l => l.done);
                const partial = logs[i]?.some(l => l.done) && !done;
                if (done) return null;
                return (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 0', borderBottom: '1px solid var(--border)' }}>
                    <div style={{ width: 6, height: 6, borderRadius: '50%', flexShrink: 0, background: partial ? '#F59E0B' : 'var(--border)' }}/>
                    <span style={{ fontSize: 13, color: 'var(--text2)' }}>{ex.name}</span>
                    {partial && <span style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 9, color: '#F59E0B', letterSpacing: 1, marginLeft: 'auto' }}>PARTIAL</span>}
                    {!partial && <span style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 9, color: 'var(--muted)', letterSpacing: 1, marginLeft: 'auto' }}>SKIPPED</span>}
                  </div>
                );
              })}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => setShowIncompletePrompt(false)} style={{
                flex: 1, background: 'var(--surface)', border: '1px solid var(--border)',
                borderRadius: 12, padding: 14, fontSize: 14, color: 'var(--text)', fontWeight: 600, cursor: 'pointer',
              }}>Keep Going</button>
              <button onClick={() => { setShowIncompletePrompt(false); handleComplete(); }} style={{
                flex: 1, background: 'var(--green)', border: 'none',
                borderRadius: 12, padding: 14, fontSize: 14, color: '#0A0A0A', fontWeight: 800, cursor: 'pointer',
              }}>Finish Anyway</button>
            </div>
          </div>
        </div>
      )}

      {/* ── EXERCISE HISTORY ── */}
      {historyEx && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 10,
          background: 'rgba(0,0,0,0.7)', display: 'flex',
          alignItems: 'flex-end', backdropFilter: 'blur(4px)',
        }}>
          <div style={{
            width: '100%', background: 'var(--card)', borderRadius: '20px 20px 0 0',
            padding: '20px 16px', paddingBottom: 'calc(20px + env(safe-area-inset-bottom, 0px))',
            maxHeight: '70vh', overflowY: 'auto',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div>
                <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 10, color: 'var(--green)', letterSpacing: 3 }}>EXERCISE HISTORY</div>
                <div style={{ fontFamily: 'Archivo Black, sans-serif', fontSize: 18, color: 'var(--text)', marginTop: 2 }}>{historyEx}</div>
              </div>
              <button onClick={() => setHistoryEx(null)} style={{
                width: 44, height: 44, borderRadius: '50%', background: 'var(--surface)',
                border: '1px solid var(--border)', color: 'var(--text)', fontSize: 18,
                display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
              }}>✕</button>
            </div>
            {historyLoading && <div style={{ textAlign: 'center', padding: 32, color: 'var(--muted)', fontFamily: 'Exo 2, sans-serif', fontSize: 11 }}>LOADING...</div>}
            {!historyLoading && historyData.length === 0 && (
              <div style={{ textAlign: 'center', padding: '32px 16px', color: 'var(--muted)', fontFamily: 'Exo 2, sans-serif', fontSize: 11, letterSpacing: 1 }}>
                NO HISTORY YET — LOG YOUR FIRST SESSION
              </div>
            )}
            {!historyLoading && historyData.map((entry, ei) => (
              <div key={ei} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 14, marginBottom: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                  <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 10, color: 'var(--green)' }}>Week {(entry.weekIdx||0)+1}</div>
                  <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 10, color: 'var(--muted)' }}>
                    {new Date(entry.date).toLocaleDateString('en-AU', { day:'numeric', month:'short', year:'2-digit' })}
                  </div>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {(entry.sets||[]).map((set, si) => (
                    <div key={si} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px', fontFamily: 'Exo 2, sans-serif', fontSize: 11, color: 'var(--text)' }}>
                      <span style={{ color: 'var(--muted)', fontSize: 10 }}>S{set.set} </span>
                      <span style={{ color: 'var(--green)', fontWeight: 700 }}>{set.reps}</span>
                      <span style={{ color: 'var(--muted)' }}> × </span>
                      <span style={{ fontWeight: 700 }}>{set.kg}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  return createPortal(modal, document.body);
}
