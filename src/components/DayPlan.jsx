import { useState, useMemo } from 'react';
import {
  DndContext, closestCenter, PointerSensor, KeyboardSensor, useSensor, useSensors,
} from '@dnd-kit/core';
import {
  SortableContext, verticalListSortingStrategy, useSortable, arrayMove, sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { SESSION_TYPES } from '../utils.js';
import { evaluateWeek, suggestSwap, dayProfile, DAY_NAMES } from '../dayRules.js';

const LIGHT = { green: '#00C46A', amber: '#F59E0B', red: '#EF4444' };

// Week shown as 7 day cards. Dates stay fixed by position; the content moves.
export default function DayPlan({ week, wkIdx, startDate, completions, onOpenSession, onReorder }) {
  const byId = useMemo(() => Object.fromEntries(week.sessions.map(s => [s.id, s])), [week]);
  const dayById = useMemo(() => Object.fromEntries(week.days.map(d => [d.id, d])), [week]);
  const recommended = week.days.map(d => d.id);
  const valid = Array.isArray(week.dayOrder) && week.dayOrder.length === recommended.length
    && recommended.every(id => week.dayOrder.includes(id));
  const order = valid ? week.dayOrder : recommended;
  const customised = valid && order.some((id, i) => id !== recommended[i]);

  const daySessions = order.map(id => (dayById[id]?.sessionIds || []).map(sid => byId[sid]).filter(Boolean));
  const { gaps, week: weekIssues } = evaluateWeek(daySessions);
  const swap = gaps.some(g => g.level === 'red') ? suggestSwap(daySessions) : null;
  const reds = gaps.filter(g => g.level === 'red').length;
  const ambers = gaps.filter(g => g.level === 'amber').length;

  const [openGap, setOpenGap] = useState(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return;
    const next = arrayMove(order, order.indexOf(active.id), order.indexOf(over.id));
    setOpenGap(null);
    onReorder(next.every((id, i) => id === recommended[i]) ? null : next);
  };

  const applySwap = () => {
    const next = [...order];
    [next[swap.i], next[swap.j]] = [next[swap.j], next[swap.i]];
    setOpenGap(null);
    onReorder(next.every((id, i) => id === recommended[i]) ? null : next);
  };

  const dateFor = pos => {
    const d = new Date(startDate);
    d.setDate(d.getDate() + wkIdx * 7 + pos);
    return d.getDate();
  };

  return (
    <div>
      {/* Week status */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, margin: '4px 2px 10px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ width: 9, height: 9, borderRadius: '50%', background: reds ? LIGHT.red : weekIssues.length || gaps.some(g => g.level === 'amber') ? LIGHT.amber : LIGHT.green }} />
          <span style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 11, color: 'var(--text2)', fontWeight: 600 }}>
            {reds
              ? `${reds} clash${reds > 1 ? 'es' : ''} in this order`
              : (ambers + weekIssues.length)
                ? `${ambers + weekIssues.length} thing${ambers + weekIssues.length > 1 ? 's' : ''} to watch`
                : customised ? 'Your order · looks good' : 'Recommended order'}
          </span>
        </div>
        {customised && (
          <button onClick={() => { setOpenGap(null); onReorder(null); }} style={linkBtn}>Reset to recommended</button>
        )}
      </div>

      {swap && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.35)', borderRadius: 10, padding: '9px 12px', marginBottom: 10 }}>
          <span style={{ fontSize: 13, color: 'var(--text)' }}>Suggestion: <b>{swap.label}</b></span>
          <button onClick={applySwap} style={{ ...pillBtn, borderColor: LIGHT.red, color: LIGHT.red }}>Apply</button>
        </div>
      )}
      {weekIssues.map((x, i) => (
        <div key={i} style={{ fontSize: 12, color: 'var(--text2)', background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.3)', borderRadius: 10, padding: '8px 12px', marginBottom: 8 }}>{x.msg}</div>
      ))}

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={order} strategy={verticalListSortingStrategy}>
          {order.map((id, pos) => (
            <div key={id}>
              {pos > 0 && (
                <GapLight gap={gaps[pos - 1]} open={openGap === pos - 1} onToggle={() => setOpenGap(openGap === pos - 1 ? null : pos - 1)} />
              )}
              <DayCard
                id={id}
                label={`${DAY_NAMES[pos]} ${dateFor(pos)}`}
                sessions={daySessions[pos]}
                wkIdx={wkIdx}
                completions={completions}
                onOpenSession={onOpenSession}
              />
            </div>
          ))}
        </SortableContext>
      </DndContext>
      <div style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 10, color: 'var(--muted)', textAlign: 'center', marginTop: 8, letterSpacing: 1 }}>
        DRAG ⠿ TO MOVE A DAY · TAP A LIGHT FOR DETAILS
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

function DayCard({ id, label, sessions, wkIdx, completions, onOpenSession }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const p = dayProfile(sessions);
  const tag = p.race ? 'RACE' : p.hard ? 'HARD' : p.long ? 'LONG' : p.b2b ? 'B2B' : p.moderate ? 'MODERATE' : p.rest ? 'REST' : 'EASY';
  const tagColor = { RACE: '#EF4444', HARD: '#F59E0B', LONG: '#10B981', B2B: '#8B5CF6', MODERATE: '#06B6D4', REST: 'var(--muted)', EASY: '#3B82F6' }[tag];
  const allDone = sessions.length > 0 && sessions.every(s => completions[`${wkIdx}_${s.id}`]?.done);

  return (
    <div ref={setNodeRef} style={{
      transform: CSS.Transform.toString(transform), transition,
      position: 'relative', zIndex: isDragging ? 5 : 'auto',
      background: 'var(--card)', border: `1px solid ${allDone ? 'var(--green)' : 'var(--border)'}`,
      borderRadius: 13, padding: '10px 12px 10px 10px',
      boxShadow: isDragging ? '0 10px 28px rgba(0,0,0,.35)' : 'none', opacity: isDragging ? 0.95 : 1,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: sessions.length ? 8 : 0 }}>
        <button ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Move ${label}`}
          style={{ all: 'unset', cursor: 'grab', touchAction: 'none', padding: '4px 6px', fontSize: 16, color: 'var(--muted)', lineHeight: 1 }}>⠿</button>
        <span style={{ fontFamily: 'Archivo Black, sans-serif', fontSize: 14, color: 'var(--text)', letterSpacing: '.3px' }}>{label}</span>
        <span style={{ marginLeft: 'auto', fontFamily: 'Exo 2, sans-serif', fontSize: 9, fontWeight: 700, letterSpacing: 1.5, color: tagColor, border: `1px solid ${tagColor}`, borderRadius: 5, padding: '2px 6px' }}>{tag}</span>
      </div>
      {sessions.length === 0 ? (
        <div style={{ fontSize: 13, color: 'var(--muted)', paddingLeft: 34 }}>Rest day</div>
      ) : (
        <div style={{ display: 'grid', gap: 6 }}>
          {sessions.map((s, i) => (
            <SessionLine key={s.id} s={s} order={sessions.length > 1 ? (i === 0 ? 'AM' : 'PM') : null}
              done={completions[`${wkIdx}_${s.id}`]?.done} onTap={() => onOpenSession(s)} />
          ))}
        </div>
      )}
    </div>
  );
}

function SessionLine({ s, order, done, onTap }) {
  const tc = SESSION_TYPES[s.type] || SESSION_TYPES.easy;
  const sub = (s.target || '').split('·').slice(0, 2).join('·').trim();
  return (
    <button onClick={onTap} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, background: 'var(--surface)', border: `1px solid ${done ? 'var(--green)' : 'var(--border)'}`, borderRadius: 10, padding: '10px 11px', cursor: 'pointer', textAlign: 'left' }}>
      <div style={{ width: 20, height: 20, borderRadius: '50%', flexShrink: 0, background: done ? 'var(--green)' : 'transparent', border: `2px solid ${done ? 'var(--green)' : 'var(--border2)'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, color: done ? '#0A0A0A' : 'transparent' }}>{done ? '✓' : ''}</div>
      <div style={{ width: 6, height: 6, borderRadius: '50%', background: tc.color, flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)', letterSpacing: '-.2px' }}>{s.name}</div>
        <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 1 }}>{sub}</div>
      </div>
      {order && <span style={{ fontFamily: 'Exo 2, sans-serif', fontSize: 9, color: 'var(--muted)', fontWeight: 700, letterSpacing: 1 }}>{order}</span>}
      <span style={{ color: 'var(--muted)', fontSize: 14 }}>›</span>
    </button>
  );
}

const linkBtn = { all: 'unset', cursor: 'pointer', fontFamily: 'Exo 2, sans-serif', fontSize: 11, color: 'var(--green)', fontWeight: 700 };
const pillBtn = { background: 'transparent', border: '1px solid', borderRadius: 8, padding: '5px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer' };
