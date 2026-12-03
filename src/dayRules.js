// ── Week layout rules (traffic lights) ──────────────────────────────────────
// Each session carries a `load`: easy | moderate | hard | long | b2b | race.
// A day's profile is built from the sessions dropped into it; rules look at
// what's stacked on one day and at neighbouring days.

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function sessionLoad(s) {
  if (s.load) return s.load;
  if (s.type === 'race') return 'race';
  if (s.type === 'long') return 'long';
  if (s.type === 'b2b') return 'b2b';
  if (s.isGym || s.hard || s.type === 'speed' || s.type === 'vest') return 'hard';
  return 'easy';
}

const isME = s => s.gymSession?.type === 'ME_JOHNSTON' || s.type === 'vest';
const isHardGym = s => s.isGym && sessionLoad(s) === 'hard' && !isME(s);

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
    gym: sessions.some(isHardGym),
    gymCount: sessions.filter(isHardGym).length,
    me: sessions.some(isME),
    hardRuns: sessions.filter(s => !s.isGym && s.type !== 'vest' && sessionLoad(s) === 'hard').length,
    count: sessions.length,
  };
}

// Issues within one day (what's stacked together).
function dayIssues(p) {
  const out = [];
  if (p.gymCount > 1) out.push({ level: 'red', msg: 'Two gym sessions on one day. Split them at least 48 hours apart.' });
  if (p.me && p.count > 1) out.push({ level: 'amber', msg: 'ME is meant to be standalone. Keep this day to the ME session only.' });
  if ((p.long || p.b2b || p.race) && p.gym) out.push({ level: 'red', msg: 'Gym on a long-run or race day. Move it to a day with a shorter run.' });
  if ((p.long || p.b2b || p.race) && p.hardRuns) out.push({ level: 'red', msg: 'A quality run stacked on a long-run day. Give it its own day.' });
  if (p.hardRuns > 1) out.push({ level: 'red', msg: 'Two quality runs on one day. Spread them out.' });
  if (p.count > 3) out.push({ level: 'amber', msg: 'Lots stacked on one day. Check it fits your time.' });
  return out;
}

// Issues between day a (earlier) and day b (the next day).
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

const worst = issues => issues.some(x => x.level === 'red') ? 'red' : issues.length ? 'amber' : 'green';

// days: 7 arrays of sessions (Mon..Sun). Returns per-day, per-gap and week-level results.
export function evaluateWeek(days) {
  const prof = days.map(dayProfile);
  const daysOut = prof.map(p => { const issues = dayIssues(p); return { level: worst(issues), issues }; });
  const gaps = [];
  for (let i = 0; i < prof.length - 1; i++) {
    const issues = pairIssues(prof[i], prof[i + 1]);
    gaps.push({ level: worst(issues), issues });
  }
  const week = [];
  prof.forEach((p, i) => {
    if (p.antTest && i >= 2 && prof[i - 2].hard) week.push({ level: 'amber', msg: `Hard session 2 days before the AnT test (${DAY_NAMES[i]}). Aim for easy days going in.` });
  });
  if (prof[0]?.b2b && prof.some(p => p.long)) week.push({ level: 'amber', msg: 'The B2B is first in the week, so it isn\'t straight after your long run.' });
  const gymDays = prof.map((p, i) => (p.gym ? i : -1)).filter(i => i >= 0);
  for (let k = 1; k < gymDays.length; k++) {
    if (gymDays[k] - gymDays[k - 1] === 1) continue; // already flagged as two hard days in a row
    if (gymDays[k] - gymDays[k - 1] < 2) week.push({ level: 'amber', msg: 'Gym sessions are less than 48 hours apart.' });
  }
  const hardCount = prof.filter(p => p.hard).length;
  if (hardCount > 3) week.push({ level: 'amber', msg: `${hardCount} hard days this week. Three is plenty.` });
  return { days: daysOut, gaps, week };
}

export function scoreWeek(days) {
  const { days: d, gaps, week } = evaluateWeek(days);
  let score = 0;
  [...d, ...gaps].forEach(g => g.issues.forEach(x => { score += x.level === 'red' ? 10 : 1; }));
  week.forEach(x => { score += x.level === 'red' ? 10 : 1; });
  return score;
}

// Best single swap of two days' contents that lowers the score. Returns {i, j, label} or null.
// locked[i] = true for days that can't move any more (in the past, or already done).
export function suggestSwap(days, locked = []) {
  const base = scoreWeek(days);
  let best = null;
  for (let i = 0; i < days.length; i++) {
    if (locked[i]) continue;
    for (let j = i + 1; j < days.length; j++) {
      if (locked[j]) continue;
      const t = [...days];
      [t[i], t[j]] = [t[j], t[i]];
      const sc = scoreWeek(t);
      if (sc < base && (!best || sc < best.score)) best = { i, j, score: sc };
    }
  }
  return best ? { ...best, label: `Swap ${DAY_NAMES[best.i]} ↔ ${DAY_NAMES[best.j]}` } : null;
}

export { DAY_NAMES };
