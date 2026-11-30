// ── Gym load progression ────────────────────────────────────────────────────
// Reads the last logged session of an exercise and suggests today's weight.
//   Hit the top of the rep range on every prescribed set → add one increment.
//   Otherwise → repeat the same weight.
//   Deload sessions → ~10% lighter. Maintain sessions → same weight. Light/primer → no suggestion.

// Top of the prescribed rep range, or null if reps aren't a plain count (e.g. "60-90sec", "30m each side").
export function topReps(reps) {
  const s = String(reps ?? '').toLowerCase();
  if (/sec|min|\dm\b|\bm\b|contacts?/.test(s)) return null;
  const m = s.match(/(\d+)\s*(?:[-–]\s*(\d+))?/);
  if (!m) return null;
  return parseInt(m[2] || m[1], 10);
}

// Smallest sensible jump for the kit.
export function increment(name) {
  const n = name.toLowerCase();
  if (n.includes('calf') || n.includes('machine') || n.includes('adductor')) return 5;
  return 2.5; // barbell, trap bar and dumbbells (your DBs go in 2.5kg steps)
}

const roundTo = (v, step) => Math.round(v / step) * step;

// mode: 'progress' | 'hold' | 'deload' | 'none'
export function sessionMode(sessionName = '') {
  const n = sessionName.toLowerCase();
  if (n.includes('primer') || n.includes('light')) return 'none';
  if (n.includes('deload')) return 'deload';
  if (n.includes('maintain')) return 'hold';
  return 'progress';
}

// last = { sets: [{reps, kg}] } from exercise history. Returns { kg, note } or null.
export function suggestLoad(ex, last, mode) {
  if (mode === 'none' || !last || !Array.isArray(last.sets) || !last.sets.length) return null;
  const kgs = last.sets.map(x => parseFloat(x.kg)).filter(v => !isNaN(v) && v > 0);
  if (!kgs.length) return null; // bodyweight last time
  const top = Math.max(...kgs);
  const working = last.sets.filter(x => parseFloat(x.kg) === top);
  const target = topReps(ex.reps);
  if (target == null) return null; // timed or distance work (plank, carries): nothing to suggest
  const lastStr = `${top}kg × ${last.sets.map(x => parseInt(x.reps, 10) || x.reps).join('/')}`;

  if (mode === 'deload') return { kg: roundTo(top * 0.9, increment(ex.name || '')), note: `Last: ${lastStr} · deload ~10% lighter` };
  if (mode === 'hold') return { kg: top, note: `Last: ${lastStr} · same weight` };

  const allHit = working.length >= (ex.sets || 1) && working.every(x => (parseInt(x.reps, 10) || 0) >= target);
  if (allHit) {
    const inc = increment(ex.name || '');
    return { kg: +(top + inc).toFixed(1), note: `Last: ${lastStr} · hit every rep, +${inc}kg` };
  }
  return { kg: top, note: `Last: ${lastStr} · repeat, aim for ${target} on every set` };
}
