import { useState, useEffect } from 'react';
import { loadProposalForWeek, decideProposalInDB, loadWeekNote } from '../supabase.js';
import { rosterFilled } from '../roster.js';
import { askWeekCheck } from '../claude.js';

// Coach panel shown above a week's day boxes:
//   1. The Sunday review's proposal for this week (approve with one tap).
//   2. A reminder (Fri–Sun) when next week's roster hasn't been filled in.
//   3. "How's my week?" — quick mid-week suggestions.
// Shifts themselves are edited on the Roster page.
export default function WeekCoach({ plan, wkIdx, user, layoutDays, unassigned, completions, onApplyProposal, lights, goToRoster }) {
  const [proposal, setProposal] = useState(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shifts, setShifts] = useState('');
  const [nextRosterMissing, setNextRosterMissing] = useState(false);
  const [check, setCheck] = useState(null);
  const [checking, setChecking] = useState(false);

  // Where "today" sits relative to this week (0 = Mon … 6 = Sun; outside 0–6 = not this week).
  const weekStart = new Date(plan.meta.startDate); weekStart.setDate(weekStart.getDate() + wkIdx * 7);
  const dayIdx = Math.floor((new Date() - weekStart) / 86400000);
  const isThisWeek = dayIdx >= 0 && dayIdx <= 6;
  const hasNextWeek = wkIdx + 1 < plan.weeks.length;

  useEffect(() => {
    let cancelled = false;
    setProposal(null); setCheck(null); setNotesOpen(false); setNextRosterMissing(false);
    if (!user) return;
    (async () => {
      const wantNext = isThisWeek && dayIdx >= 4 && hasNextWeek; // Fri, Sat, Sun
      const [p, note, nextNote] = await Promise.all([
        loadProposalForWeek(user.id, wkIdx),
        loadWeekNote(user.id, wkIdx),
        wantNext ? loadWeekNote(user.id, wkIdx + 1) : Promise.resolve('x'),
      ]);
      if (cancelled) return;
      setProposal(p);
      setShifts(note || '');
      setNextRosterMissing(wantNext && nextNote !== null && !rosterFilled(nextNote));
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, wkIdx]);

  const decide = async status => {
    if (!proposal || busy) return;
    setBusy(true);
    if (status === 'approved') onApplyProposal(proposal);
    const ok = await decideProposalInDB(user.id, proposal.id, status);
    if (ok) setProposal({ ...proposal, status });
    setBusy(false);
  };

  const runCheck = async () => {
    setChecking(true);
    const shiftsText = shifts;
    const reply = await askWeekCheck({ plan, wkIdx, layoutDays, unassigned, completions, shifts: shiftsText, proposal, lights });
    setCheck(reply);
    setChecking(false);
  };

  const changes = Array.isArray(proposal?.changes) ? proposal.changes : [];
  const pending = proposal?.status === 'pending';
  const approved = proposal?.status === 'approved';

  return (
    <div style={{ display: 'grid', gap: 10, marginBottom: 12 }}>
      {pending && (
        <div style={{ ...card, borderColor: 'var(--green)' }}>
          <div style={eyebrow}>COACH PROPOSAL · WEEK {wkIdx + 1}</div>
          {proposal.review && <p style={para}><b>Last week:</b> {proposal.review}</p>}
          {proposal.summary && <p style={para}><b>This week:</b> {proposal.summary}</p>}
          {changes.length > 0 && (
            <ul style={{ margin: '6px 0 0', paddingLeft: 18, display: 'grid', gap: 3 }}>
              {changes.map((c, i) => <li key={i} style={{ fontSize: 13, color: 'var(--text2)' }}>{c}</li>)}
            </ul>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button disabled={busy} onClick={() => decide('approved')} style={{ ...btn, background: 'var(--green)', color: '#0A0A0A', borderColor: 'var(--green)' }}>Approve</button>
            <button disabled={busy} onClick={() => decide('dismissed')} style={btn}>Dismiss</button>
          </div>
        </div>
      )}

      {approved && (
        <div style={card}>
          <button onClick={() => setNotesOpen(o => !o)} style={{ all: 'unset', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', width: '100%' }}>
            <span style={eyebrow}>COACH NOTES · APPROVED</span>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>{notesOpen ? 'Hide' : 'Show'}</span>
          </button>
          {notesOpen && (
            <div style={{ marginTop: 6 }}>
              {proposal.review && <p style={para}><b>Last week:</b> {proposal.review}</p>}
              {proposal.summary && <p style={para}><b>This week:</b> {proposal.summary}</p>}
              {changes.map((c, i) => <div key={i} style={{ fontSize: 13, color: 'var(--text2)' }}>• {c}</div>)}
            </div>
          )}
        </div>
      )}

      {nextRosterMissing && (
        <button onClick={() => goToRoster && goToRoster(wkIdx + 1)}
          style={{ ...card, borderColor: '#F59E0B', textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10, width: '100%' }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#F59E0B', flexShrink: 0 }} />
          <span style={{ flex: 1, fontSize: 13, color: 'var(--text)' }}>
            <b>Add next week's roster</b> so Sunday's review can plan around your shifts.
          </span>
          <span style={{ color: 'var(--muted)' }}>›</span>
        </button>
      )}

      <div style={card}>
        <button onClick={runCheck} disabled={checking} style={{ ...btn, width: '100%' }}>
          {checking ? 'Checking your week…' : 'How\'s my week?'}
        </button>
        {check && <div style={{ fontSize: 13, color: 'var(--text)', whiteSpace: 'pre-wrap', marginTop: 10, lineHeight: 1.5 }}>{check}</div>}
        {goToRoster && (
          <button onClick={() => goToRoster(wkIdx)} style={{ all: 'unset', cursor: 'pointer', fontSize: 12, color: 'var(--muted)', marginTop: 8, display: 'block' }}>
            {rosterFilled(shifts) ? 'Roster set for this week · Edit' : 'No roster for this week · Add'} ›
          </button>
        )}
      </div>
    </div>
  );
}

const card = { background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 13, padding: 12 };
const eyebrow = { fontFamily: 'Exo 2, sans-serif', fontSize: 10, fontWeight: 700, letterSpacing: 1.5, color: 'var(--muted)' };
const para = { fontSize: 13, color: 'var(--text)', margin: '6px 0 0', lineHeight: 1.45 };
const btn = { background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 9, padding: '9px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer' };
