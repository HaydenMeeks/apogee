// ── Day ordering rules (traffic lights) ─────────────────────────────────────
// Each session carries a `load`: easy | moderate | hard | long | b2b | race.
// A day's profile is built from its sessions; rules look at neighbouring days.

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function sessionLoad(s) {
  if (s.load) return s.load;
  if (s.type === 'race') return 'race';
  if (s.type === 'long') return 'long';
  if (s.type === 'b2b') return 'b2b';
  if (s.isGym || s.hard || s.type === 'speed' || s.type === 'vest') return 'hard';
  return 'easy';
}

export function dayProfile(sessions) {
  const loads = sessions.map(sessionLoad);
  return {
    rest: sessions.length === 0,
    hard: loads.includes('hard'),
    moderate: loads.includes('moderate'),
    long: loads.includes('long'),
    b2b: loads.includes('b2b'),
    race: loads.includes('race'),
    antTest: sessions.some(s => /AnT Test/i.test(s.name || '')),
    gym: sessions.some(s => s.isGym && sessionLoad(s) === 'hard'),
  };
}

// Returns the issues between day a (earlier) and day b (the next day).
function pairIssues(a, b) {
  const out = [];
  if (a.hard && b.hard) out.push({ level: 'red', msg: 'Two hard days in a row. Put an easy or rest day between them.' });
  if (a.hard && b.long) out.push({ level: 'red', msg: 'Hard day right before the long run. Your legs will be flat for it.' });
  if ((a.hard || a.long || a.b2b) && b.race) out.push({ level: 'red', msg: 'Keep the day before a race easy or rest.' });
  if (a.race && (b.hard || b.long || b.b2b)) out.push({ level: 'red', msg: 'The day after a race should be rest or easy.' });
  if ((a.long || a.b2b) && b.hard && !a.race) out.push({ level: 'amber', msg: 'Hard session straight after a long day. Expect it to feel heavy; keep it to RPE.' });
  if (b.b2b && !a.long) out.push({ level: 'amber', msg: 'The B2B works best the day after your long run.' });
  if (a.moderate && b.antTest) out.push({ level: 'amber', msg: 'Go into the AnT test off easy days for a clean result.' });
  return out;
}

// days: array (in current order) of session arrays. Returns per-gap results + week-level issues.
export function evaluateWeek(days) {
  const prof = days.map(dayProfile);
  const gaps = [];
  for (let i = 0; i < prof.length - 1; i++) {
    const issues = pairIssues(prof[i], prof[i + 1]);
    const level = issues.some(x => x.level === 'red') ? 'red' : issues.length ? 'amber' : 'green';
    gaps.push({ level, issues });
  }
  const week = [];
  // AnT test needs ~2 easy days before it
  prof.forEach((p, i) => {
    if (!p.antTest) return;
    if (i >= 2 && prof[i - 2].hard) week.push({ level: 'amber', msg: `Hard session 2 days before the AnT test (${DAY_NAMES[i]}). Aim for easy days going in.` });
  });
  // A B2B with no long run the day before (incl. a B2B moved to Monday)
  if (prof[0]?.b2b && prof.some(p => p.long)) week.push({ level: 'amber', msg: 'The B2B is first in the week, so it isn\'t straight after your long run.' });
  // Gym sessions need ~48h between them
  const gymDays = prof.map((p, i) => (p.gym ? i : -1)).filter(i => i >= 0);
  for (let k = 1; k < gymDays.length; k++) {
    if (gymDays[k] - gymDays[k - 1] < 2) week.push({ level: 'amber', msg: 'Gym sessions are less than 48 hours apart.' });
  }
  const hardCount = prof.filter(p => p.hard).length;
  if (hardCount > 3) week.push({ level: 'amber', msg: `${hardCount} hard days this week. Three is plenty.` });
  return { gaps, week };
}

export function scoreWeek(days) {
  const { gaps, week } = evaluateWeek(days);
  let score = 0;
  gaps.forEach(g => g.issues.forEach(x => { score += x.level === 'red' ? 10 : 1; }));
  week.forEach(x => { score += x.level === 'red' ? 10 : 1; });
  return score;
}

// Best single swap that lowers the score. Returns {i, j, label} or null.
export function suggestSwap(days) {
  const base = scoreWeek(days);
  let best = null;
  for (let i = 0; i < days.length; i++) {
    for (let j = i + 1; j < days.length; j++) {
      const t = [...days];
      [t[i], t[j]] = [t[j], t[i]];
      const sc = scoreWeek(t);
      if (sc < base && (!best || sc < best.score)) best = { i, j, score: sc };
    }
  }
  return best ? { ...best, label: `Swap ${DAY_NAMES[best.i]} ↔ ${DAY_NAMES[best.j]}` } : null;
}

export { DAY_NAMES };
