// Weekly km top-up: when the week is behind its km target, suggest small bumps to the
// easy and long runs still to come. Tests, hard sessions and gym are never touched.
//
// Guardrails:
//  - each session grows by at most PER_SESSION_CAP of its ORIGINAL length (baseTarget/baseKm),
//    so pressing Update again never compounds;
//  - the whole week grows by at most WEEK_CAP of the weekly km target;
//  - the rest of the gap is let go.

export const PER_SESSION_CAP = 0.10;
export const WEEK_CAP = 0.10;

const FLEX_TYPES = ['easy', 'long', 'b2b'];
const isTest = s => /test|retest|drift|time ?trial/i.test(s.name || '');

const parseMins = target => {
  const m = String(target || '').match(/(\d+)\s*min/);
  return m ? parseInt(m[1], 10) : 0;
};
const parseKm = s => {
  const k = parseFloat(s.km);
  if (k > 0) return k;
  const m = String(s.target || '').match(/([\d.]+)\s*k(m)?\b/i);
  return m ? parseFloat(m[1]) : 0;
};
const fmtTarget = (mins, km) => `${mins}min · ${Number.isInteger(km) ? km : km.toFixed(1)}km`;

// week: plan week. doneKm: km already logged this week. isDone(id): session ticked off.
// Returns null when there is nothing to suggest.
export function suggestTopUp(week, doneKm, isDone) {
  const targetKm = parseFloat(week?.targets?.km);
  if (!(targetKm > 0)) return null;

  const unassigned = new Set(week.layout?.unassigned || []);
  const remaining = (week.sessions || []).filter(s =>
    !s.isGym && s.type !== 'rest' && s.type !== 'mobility' && !isDone(s.id) && !unassigned.has(s.id));
  if (!remaining.length) return null;

  const plannedKm = remaining.reduce((a, s) => a + parseKm(s), 0);
  const projected = doneKm + plannedKm;
  const gap = targetKm - projected;
  if (gap < 1) return null;

  const flex = remaining
    .filter(s => FLEX_TYPES.includes(s.type) && !s.hard && !isTest(s))
    .map(s => {
      const baseTarget = s.baseTarget || s.target;
      const baseMins = parseMins(baseTarget);
      const baseKm = parseFloat(s.baseKm) || parseKm({ km: s.baseKm ?? s.km, target: baseTarget });
      const curKm = parseKm(s);
      const roomKm = Math.max(0, baseKm * (1 + PER_SESSION_CAP) - curKm);
      return { s, baseTarget, baseMins, baseKm, curKm, roomKm };
    })
    .filter(x => x.baseMins > 0 && x.baseKm > 0 && x.roomKm > 0.2);
  if (!flex.length) return null;

  // Already-applied bumps count toward the weekly cap.
  const alreadyAdded = (week.sessions || []).reduce((a, s) =>
    a + (s.baseKm != null ? Math.max(0, parseKm(s) - parseFloat(s.baseKm)) : 0), 0);
  let budget = Math.min(gap, Math.max(0, targetKm * WEEK_CAP - alreadyAdded));
  if (budget < 0.5) return null;

  // Share the budget in proportion to each session's room, then round to 5-minute steps.
  const totalRoom = flex.reduce((a, x) => a + x.roomKm, 0);
  const changes = [];
  for (const x of flex) {
    const addKm = Math.min(x.roomKm, budget * (x.roomKm / totalRoom));
    const paceMinPerKm = x.baseMins / x.baseKm;
    const curMins = parseMins(x.s.target) || x.baseMins;
    const capMins = Math.floor((x.baseMins * (1 + PER_SESSION_CAP)) / 5) * 5;
    const newMins = Math.min(capMins, Math.round((curMins + addKm * paceMinPerKm) / 5) * 5);
    if (newMins <= curMins) continue;
    const newKm = Math.round((newMins / paceMinPerKm) * 10) / 10;
    changes.push({
      id: x.s.id, name: x.s.name,
      from: x.s.target, to: fmtTarget(newMins, newKm),
      addKm: newKm - x.curKm,
      edit: { target: fmtTarget(newMins, newKm), km: newKm, baseTarget: x.baseTarget, baseKm: x.baseKm },
    });
  }
  if (!changes.length) return null;

  const addKm = changes.reduce((a, c) => a + c.addKm, 0);
  return {
    targetKm, doneKm, projected,
    newProjected: projected + addKm,
    changes,
    untouched: remaining.filter(s => !changes.some(c => c.id === s.id)).map(s => s.name),
  };
}
