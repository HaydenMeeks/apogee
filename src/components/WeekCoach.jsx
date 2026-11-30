import { useState, useEffect, useRef } from 'react';
import { loadProposalForWeek, decideProposalInDB, loadWeekNote, saveWeekNote } from '../supabase.js';
import { askWeekCheck } from '../claude.js';

// Coach panel shown above a week's day boxes:
//   1. The Sunday review's proposal for this week (approve with one tap).
//   2. A shifts/commitments box the Sunday review reads.
//   3. "How's my week?" — quick mid-week suggestions.
export default function WeekCoach({ plan, wkIdx, user, layoutDays, unassigned, completions, onApplyProposal, lights }) {
  const [proposal, setProposal] = useState(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shifts, setShifts] = useState('');
  const [shiftsState, setShiftsState] = useState(''); // '', 'saving', 'saved', 'error'
  const [check, setCheck] = useState(null);
  const [checking, setChecking] = useState(false);
  const saveTimer = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setProposal(null); setCheck(null); setNotesOpen(false); setShiftsState('');
    if (!user) return;
    (async () => {
      const [p, note] = await Promise.all([loadProposalForWeek(user.id, wkIdx), loadWeekNote(user.id, wkIdx)]);
      if (cancelled) return;
      setProposal(p);
      setShifts(note || '');
    })();
    return () => { cancelled = true; };
  }, [user, wkIdx]);

  const onShiftsChange = v => {
    setShifts(v);
    if (!user) return;
    setShiftsState('saving');
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      const ok = await saveWeekNote(user.id, wkIdx, v);
      setShiftsState(ok ? 'saved' : 'error');
    }, 700);
  };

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

      <div style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <label htmlFor={`shifts-${wkIdx}`} style={eyebrow}>SHIFTS & COMMITMENTS</label>
          <span style={{ fontSize: 11, color: shiftsState === 'error' ? '#EF4444' : 'var(--muted)' }}>
            {shiftsState === 'saving' ? 'Saving…' : shiftsState === 'saved' ? 'Saved' : shiftsState === 'error' ? 'Couldn\'t save' : ''}
          </span>
        </div>
        <textarea id={`shifts-${wkIdx}`} value={shifts} onChange={e => onShiftsChange(e.target.value)} rows={2}
          placeholder="This week's shifts, e.g. Mon–Thu 0530–1330, Fri off"
          style={{ width: '100%', marginTop: 6, background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', fontSize: 14, fontFamily: 'inherit', resize: 'vertical', boxSizing: 'border-box' }} />
        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>Your shifts for this week. For next week, open next week and fill in its box before the Sunday review (about 6:40pm).</div>
      </div>

      <div style={card}>
        <button onClick={runCheck} disabled={checking} style={{ ...btn, width: '100%' }}>
          {checking ? 'Checking your week…' : 'How\'s my week?'}
        </button>
        {check && <div style={{ fontSize: 13, color: 'var(--text)', whiteSpace: 'pre-wrap', marginTop: 10, lineHeight: 1.5 }}>{check}</div>}
      </div>
    </div>
  );
}

const card = { background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 13, padding: 12 };
const eyebrow = { fontFamily: 'Exo 2, sans-serif', fontSize: 10, fontWeight: 700, letterSpacing: 1.5, color: 'var(--muted)' };
const para = { fontSize: 13, color: 'var(--text)', margin: '6px 0 0', lineHeight: 1.45 };
const btn = { background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 9, padding: '9px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer' };
