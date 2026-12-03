import { useState, useMemo, useEffect } from 'react';
import CorosTag, { isFromCoros } from './CorosTag.jsx';
import {
  DndContext, closestCorners, PointerSensor, KeyboardSensor, useSensor, useSensors, useDroppable, DragOverlay,
} from '@dnd-kit/core';
import {
  SortableContext, verticalListSortingStrategy, useSortable, arrayMove, sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { SESSION_TYPES } from '../utils.js';
import { evaluateWeek, suggestSwap, dayProfile, DAY_NAMES } from '../dayRules.js';
import WeekCoach from './WeekCoach.jsx';

const LIGHT = { green: '#00C46A', amber: '#F59E0B', red: '#EF4444' };
const KEYS = ['d0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'un'];

// The plan's recommended layout: week.days = 7 × { sessionIds }.
function recommendedLayout(week) {
  const out = Object.fromEntries(KEYS.map(k => [k, []]));
  week.days.forEach((d, i) => { if (i < 7) out[`d${i}`] = [...d.sessionIds]; });
  return out;
}

// Current layout: saved week.layout if present, else an old day reorder, else recommended.
// Any session missing from the saved layout (plan changed) goes back to its recommended day.
function currentLayout(week) {
  const rec = recommendedLayout(week);
  let lay = null;
  if (week.layout && Array.isArray(week.layout.days)) {
    lay = Object.fromEntries(KEYS.map(k => [k, []]));
    week.layout.days.forEach((ids, i) => { if (i < 7) lay[`d${i}`] = [...ids]; });
    lay.un = [...(week.layout.unassigned || [])];
  } else if (Array.isArray(week.dayOrder)) {
    const byId = Object.fromEntries(week.days.map(d => [d.id, d.sessionIds]));
    lay = Object.fromEntries(KEYS.map(k => [k, []]));
    week.dayOrder.forEach((id, i) => { if (i < 7 && byId[id]) lay[`d${i}`] = [...byId[id]]; });
  }
  if (!lay) return rec;
  const valid = new Set(week.sessions.map(s => s.id));
  KEYS.forEach(k => { lay[k] = lay[k].filter(id => valid.has(id)); });
  const placed = new Set(KEYS.flatMap(k => lay[k]));
  KEYS.forEach(k => rec[k].forEach(id => { if (!placed.has(id)) lay[k].push(id); }));
  return lay;
}

const sameLayout = (a, b) => KEYS.every(k => a[k].length === b[k].length && a[k].every((id, i) => id === b[k][i]));

export default function DayPlan({ week, wkIdx, startDate, completions, onOpenSession, onLayoutChange, saveOk, plan, user, onApplyProposal }) {
  const byId = useMemo(() => Object.fromEntries(week.sessions.map(s => [s.id, s])), [week]);
  const rec = useMemo(() => recommendedLayout(week), [week]);
  const [items, setItems] = useState(() => currentLayout(week));
  const [activeId, setActiveId] = useState(null);
  const [openGap, setOpenGap] = useState(null);

  // Re-sync when the week (or its saved layout) changes from outside.
  useEffect(() => { setItems(currentLayout(week)); setOpenGap(null); }, [week, wkIdx]);

  const customised = !sameLayout(items, rec);
  const daySessions = KEYS.slice(0, 7).map(k => items[k].map(id => byId[id]).filter(Boolean));
  const evalRes = evaluateWeek(daySessions);
  // A day is locked once it's in the past or everything on it is done: it can't be reshuffled,
  // so clashes that only involve locked days aren't counted and swaps never touch them.
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const locked = daySessions.map((ss, i) => {
    const d = new Date(`${startDate}T00:00:00`); d.setDate(d.getDate() + wkIdx * 7 + i);
    return d < today || (ss.length > 0 && ss.every(s => completions[`${wkIdx}_${s.id}`]?.done));
  });
  const live = [...evalRes.days.filter((_, i) => !locked[i]), ...evalRes.gaps.filter((_, i) => !(locked[i] && locked[i + 1]))];
  const anyRed = live.some(g => g.level === 'red');
  const swap = anyRed ? suggestSwap(daySessions, locked) : null;
  const redCount = live.filter(g => g.level === 'red').length;
  const amberCount = live.filter(g => g.level === 'amber').length + (locked.every(Boolean) ? 0 : evalRes.week.length);

  const weekEnd = new Date(startDate); weekEnd.setDate(weekEnd.getDate() + wkIdx * 7 + 7);
  const weekOver = new Date() >= weekEnd;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const findContainer = id => (KEYS.includes(id) ? id : KEYS.find(k => items[k].includes(id)));

  const persist = next => {
    onLayoutChange(sameLayout(next, rec) ? null : { days: KEYS.slice(0, 7).map(k => next[k]), unassigned: next.un });
  };

  const onDragOver = ({ active, over }) => {
    if (!over) return;
    const from = findContainer(active.id), to = findContainer(over.id);
    if (!from || !to || from === to) return;
    setItems(prev => {
      const fromItems = prev[from].filter(id => id !== active.id);
      const toItems = [...prev[to]];
      const overIdx = toItems.indexOf(over.id);
      toItems.splice(overIdx >= 0 ? overIdx : toItems.length, 0, active.id);
      return { ...prev, [from]: fromItems, [to]: toItems };
    });
  };

  const onDragEnd = ({ active, over }) => {
    setActiveId(null);
    if (!over) { setItems(currentLayout(week)); return; }
    const c = findContainer(active.id), o = findContainer(over.id);
    let next = items;
    if (c && c === o) {
      const a = items[c].indexOf(active.id), b = items[c].indexOf(over.id);
      if (b >= 0 && a !== b) next = { ...items, [c]: arrayMove(items[c], a, b) };
    }
    setItems(next);
    setOpenGap(null);
    persist(next);
  };

  const applySwap = () => {
    const a = `d${swap.i}`, b = `d${swap.j}`;
    const next = { ...items, [a]: items[b], [b]: items[a] };
    setItems(next); setOpenGap(null); persist(next);
  };

  const reset = () => { setItems(rec); setOpenGap(null); onLayoutChange(null); };

  const dateFor = pos => { const d = new Date(startDate); d.setDate(d.getDate() + wkIdx * 7 + pos); return d.getDate(); };

  return (
    <div>
      {plan && (
        <WeekCoach plan={plan} wkIdx={wkIdx} user={user} layoutDays={daySessions}
          unassigned={items.un.map(id => byId[id]).filter(Boolean)} completions={completions}
          onApplyProposal={onApplyProposal || (() => {})}
          lights={redCount ? `${redCount} red clash(es): ${[...evalRes.days, ...evalRes.gaps].flatMap(g => g.issues.filter(x => x.level === 'red').map(x => x.msg)).join(' ')}`
            : amberCount ? `no red clashes; ${amberCount} amber note(s)` : 'all green'} />
      )}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, margin: '4px 2px 10px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ width: 9, height: 9, borderRadius: '50%', background: redCount ? LIGHT.red : amberCount ? LIGHT.amber : LIGHT.green }} />
          <span style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 11, color: 'var(--text2)', fontWeight: 600 }}>
            {redCount ? `${redCount} clash${redCount > 1 ? 'es' : ''} this week`
              : amberCount ? `${amberCount} thing${amberCount > 1 ? 's' : ''} to watch`
              : customised ? 'Your layout · looks good' : 'Recommended layout'}
          </span>
        </div>
        {customised && <button onClick={reset} style={linkBtn}>Reset to recommended</button>}
      </div>

      {saveOk === false && (
        <div style={{ fontSize: 12, color: 'var(--text2)', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.35)', borderRadius: 10, padding: '8px 12px', marginBottom: 10 }}>
          Couldn't save your layout to the cloud. It's kept on this phone, but may not show on other devices.
        </div>
      )}
      {swap && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.35)', borderRadius: 10, padding: '9px 12px', marginBottom: 10 }}>
          <span style={{ fontSize: 13, color: 'var(--text)' }}>Suggestion: <b>{swap.label}</b></span>
          <button onClick={applySwap} style={{ ...pillBtn, borderColor: LIGHT.red, color: LIGHT.red }}>Apply</button>
        </div>
      )}
      {evalRes.week.map((x, i) => (
        <div key={i} style={{ fontSize: 12, color: 'var(--text2)', background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.3)', borderRadius: 10, padding: '8px 12px', marginBottom: 8 }}>{x.msg}</div>
      ))}

      <DndContext sensors={sensors} collisionDetection={closestCorners}
        onDragStart={({ active }) => setActiveId(active.id)} onDragOver={onDragOver} onDragEnd={onDragEnd}
        onDragCancel={() => { setActiveId(null); setItems(currentLayout(week)); }}>
        {KEYS.slice(0, 7).map((k, pos) => (
          <div key={k}>
            {pos > 0 && <GapLight gap={evalRes.gaps[pos - 1]} open={openGap === pos - 1} onToggle={() => setOpenGap(openGap === pos - 1 ? null : pos - 1)} />}
            <DayBox id={k} label={`${DAY_NAMES[pos]} ${dateFor(pos)}`} ids={items[k]} byId={byId}
              dayEval={evalRes.days[pos]} wkIdx={wkIdx} completions={completions} onOpenSession={onOpenSession} />
          </div>
        ))}
        <div style={{ height: 14 }} />
        <DayBox id="un" label="UNASSIGNED" ids={items.un} byId={byId} wkIdx={wkIdx} completions={completions}
          onOpenSession={onOpenSession} unassigned weekOver={weekOver} />
        <DragOverlay>
          {activeId && byId[activeId] ? <SessionCard s={byId[activeId]} done={completions[`${wkIdx}_${activeId}`]?.done} overlay /> : null}
        </DragOverlay>
      </DndContext>

      <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 10, color: 'var(--muted)', textAlign: 'center', marginTop: 10, letterSpacing: 1 }}>
        DRAG ⠿ TO MOVE A SESSION · TAP A LIGHT FOR DETAILS
      </div>
    </div>
  );
}

function GapLight({ gap, open, onToggle }) {
  const c = LIGHT[gap.level];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', margin: '2px 0' }}>
      <button onClick={onToggle} aria-label={`Day transition: ${gap.level}`} style={{ all: 'unset', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, padding: '3px 8px' }}>
        <span style={{ width: 1, height: 8, background: 'var(--border)' }} />
        <span style={{ width: 10, height: 10, borderRadius: '50%', background: c, boxShadow: gap.level === 'green' ? 'none' : `0 0 0 3px ${c}33` }} />
        <span style={{ width: 1, height: 8, background: 'var(--border)' }} />
      </button>
      {open && (
        <div style={{ fontSize: 12, color: 'var(--text2)', background: 'var(--card)', border: `1px solid ${c}`, borderRadius: 8, padding: '7px 10px', margin: '2px 0 4px', maxWidth: 320, textAlign: 'center' }}>
          {gap.issues.length ? gap.issues.map((x, i) => <div key={i}>{x.msg}</div>) : 'Good transition.'}
        </div>
      )}
    </div>
  );
}

function DayBox({ id, label, ids, byId, dayEval, wkIdx, completions, onOpenSession, unassigned, weekOver }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  const sessions = ids.map(x => byId[x]).filter(Boolean);
  const p = dayProfile(sessions);
  const tag = unassigned ? null : p.race ? 'RACE' : p.hard ? 'HARD' : p.long ? 'LONG' : p.b2b ? 'B2B' : p.moderate ? 'MODERATE' : p.rest ? 'REST' : 'EASY';
  const tagColor = { RACE: '#EF4444', HARD: '#F59E0B', LONG: '#10B981', B2B: '#8B5CF6', MODERATE: '#06B6D4', REST: 'var(--muted)', EASY: '#3B82F6' }[tag];
  const allDone = sessions.length > 0 && sessions.every(s => completions[`${wkIdx}_${s.id}`]?.done);
  const issueColor = dayEval && dayEval.level !== 'green' ? LIGHT[dayEval.level] : null;

  return (
    <div ref={setNodeRef} style={{
      background: unassigned ? 'transparent' : 'var(--card)',
      border: `1px ${unassigned ? 'dashed' : 'solid'} ${isOver ? 'var(--green)' : issueColor || (allDone ? 'var(--green)' : 'var(--border)')}`,
      borderRadius: 13, padding: 10, minHeight: 52, transition: 'border-color .15s',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: sessions.length ? 8 : 0 }}>
        <span style={{ fontFamily: 'Archivo Black, sans-serif', fontSize: unassigned ? 11 : 14, letterSpacing: unassigned ? 2 : .3, color: unassigned ? 'var(--muted)' : 'var(--text)' }}>{label}</span>
        {unassigned && sessions.length > 0 && <span style={{ fontSize: 11, color: 'var(--muted)' }}>{weekOver ? `· ${sessions.length} missed` : `· ${sessions.length}`}</span>}
        {tag && <span style={{ marginLeft: 'auto', fontFamily: 'Exo 2, sans-serif', fontSize: 9, fontWeight: 700, letterSpacing: 1.5, color: tagColor, border: `1px solid ${tagColor}`, borderRadius: 5, padding: '2px 6px' }}>{tag}</span>}
      </div>
      {dayEval && dayEval.issues.map((x, i) => (
        <div key={i} style={{ fontSize: 12, color: LIGHT[x.level], marginBottom: 6 }}>{x.msg}</div>
      ))}
      <SortableContext id={id} items={ids} strategy={verticalListSortingStrategy}>
        {sessions.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--muted)' }}>
            {unassigned ? 'Drop sessions here you can\'t fit this week. Anything left here is counted as missed.' : 'Rest day'}
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 6 }}>
            {sessions.map((s, i) => (
              <SortableSession key={s.id} s={s} order={!unassigned && sessions.length > 1 ? (i === 0 ? 'AM' : i === 1 ? 'PM' : `#${i + 1}`) : null}
                done={completions[`${wkIdx}_${s.id}`]?.done} coros={isFromCoros(completions[`${wkIdx}_${s.id}`])} onTap={() => onOpenSession(s)} />
            ))}
          </div>
        )}
      </SortableContext>
    </div>
  );
}

function SortableSession({ s, order, done, coros, onTap }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: s.id });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.35 : 1 }}>
      <SessionCard s={s} order={order} done={done} coros={coros} onTap={onTap}
        handle={<button ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Move ${s.name}`}
          onClick={e => e.stopPropagation()}
          style={{ all: 'unset', cursor: 'grab', touchAction: 'none', padding: '6px 4px', fontSize: 16, color: 'var(--muted)', lineHeight: 1 }}>⠿</button>} />
    </div>
  );
}

function SessionCard({ s, order, done, coros, onTap, handle, overlay }) {
  const tc = SESSION_TYPES[s.type] || SESSION_TYPES.easy;
  const sub = (s.target || '').split('·').slice(0, 2).join('·').trim();
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--surface)', border: `1px solid ${done ? 'var(--green)' : 'var(--border)'}`, borderRadius: 10, padding: '6px 10px 6px 6px', boxShadow: overlay ? '0 10px 28px rgba(0,0,0,.4)' : 'none' }}>
      {handle || <span style={{ padding: '6px 4px', fontSize: 16, color: 'var(--muted)' }}>⠿</span>}
      <button onClick={onTap} style={{ all: 'unset', cursor: 'pointer', flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, padding: '4px 0' }}>
        <div style={{ width: 20, height: 20, borderRadius: '50%', flexShrink: 0, background: done ? 'var(--green)' : 'transparent', border: `2px solid ${done ? 'var(--green)' : 'var(--border2)'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, color: done ? '#0A0A0A' : 'transparent' }}>{done ? '✓' : ''}</div>
        <div style={{ width: 6, height: 6, borderRadius: '50%', background: tc.color, flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 700, color: 'var(--text)', letterSpacing: '-.2px' }}>{s.name}{coros && <CorosTag />}</div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 1 }}>{sub}</div>
        </div>
        {order && <span style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 9, color: 'var(--muted)', fontWeight: 700, letterSpacing: 1 }}>{order}</span>}
        <span style={{ color: 'var(--muted)', fontSize: 14 }}>›</span>
      </button>
    </div>
  );
}

const linkBtn = { all: 'unset', cursor: 'pointer', fontFamily: 'Exo 2, sans-serif', fontSize: 11, color: 'var(--green)', fontWeight: 700 };
const pillBtn = { background: 'transparent', border: '1px solid', borderRadius: 8, padding: '5px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer' };
