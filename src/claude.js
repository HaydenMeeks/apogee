// ── Claude API integration ────────────────────────────────
// Called via Vercel serverless function to keep API key server-side

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function weekIndexNow(plan) {
  if (!plan?.meta?.startDate) return 0;
  return Math.floor((new Date() - new Date(plan.meta.startDate)) / (7 * 86400000));
}

function athleteContext(plan) {
  const races = (plan?.meta?.races || []).map(r => `- ${r.name}${r.goal ? ` (${r.goal})` : ''}`).join('\n');
  const z = plan?.meta?.hrZones || {};
  return `You are the AI coach in APOGEE, Hayden Meaclem's training app (95kg, Melbourne, shift worker in rail operations).

Plan: ${plan?.meta?.name || 'Training block'}
Races:
${races || '- none listed'}

Method: Johnston/Evoke. Easy runs capped at HR ${z.easyCap || 138}; Z2 uphill treadmill ${z.z2Treadmill || '140-145'}; long runs cap ${z.longCap || 145}. AeT ${z.AeT || '141-146'}, AnT ~${z.AnT || 157}. About 80/20 by session: Tuesday threshold/hill work and Thursday hill sprints are the quality days, gym in the PM on those days. Big back-to-back weekends are the priority.

Rules: never cram missed sessions into later days; don't put two hard days in a row or a hard day before the long run; volume rises at most ~10% a week and only if the last week went well. Do not ask about the Achilles.`;
}

async function callClaude(messages, systemPrompt) {
  const response = await fetch('/api/claude', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, systemPrompt }),
  });
  if (!response.ok) throw new Error('API error');
  const data = await response.json();
  return data.content;
}

export async function askClaude(messages, plan, completions, weekRatings) {
  const curWk = weekIndexNow(plan);
  const currentWeek = plan?.weeks?.[curWk];
  const systemPrompt = `${athleteContext(plan)}

Current week: ${curWk + 1} of ${plan?.weeks?.length || '?'} · ${currentWeek?.phase || ''}
This week's sessions:
${currentWeek?.sessions?.map(s => `- ${s.name}: ${s.target}`).join('\n') || 'No sessions'}

Week ratings (1=Too Easy, 2=About Right, 3=Too Hard):
${Object.entries(weekRatings || {}).slice(-4).map(([w, r]) => `Week ${w}: ${['', 'Too Easy', 'About Right', 'Too Hard'][r]}`).join('\n') || 'No ratings yet'}

Sessions ticked this week: ${currentWeek?.sessions?.filter(s => completions?.[`${curWk}_${s.id}`]?.done).length || 0} of ${currentWeek?.sessions?.length || 0}

Keep responses concise and practical. Plain text, no markdown headers. Be direct.`;
  try {
    return await callClaude(messages, systemPrompt);
  } catch (err) {
    console.error('Claude API error:', err);
    return 'Sorry, having trouble connecting right now. Try again in a moment.';
  }
}

// "How's my week?" — quick suggestions for the week on screen.
// layoutDays: 7 arrays of sessions in the order currently laid out; unassigned: sessions not placed.
export async function askWeekCheck({ plan, wkIdx, layoutDays, unassigned, completions, shifts, proposal, lights }) {
  const start = new Date(plan.meta.startDate);
  start.setDate(start.getDate() + wkIdx * 7);
  const today = new Date();
  const dayIdx = Math.floor((today - start) / 86400000);
  const line = s => {
    const c = completions?.[`${wkIdx}_${s.id}`];
    return `${s.name} (${s.target || ''})${c?.done ? ' — DONE' : ''}`;
  };
  const days = layoutDays.map((sessions, i) => {
    const d = new Date(start); d.setDate(d.getDate() + i);
    const when = i < dayIdx ? 'past' : i === dayIdx ? 'TODAY' : 'upcoming';
    return `${DAY_NAMES[i]} ${d.getDate()}/${d.getMonth() + 1} [${when}]: ${sessions.length ? sessions.map(line).join(' + ') : 'rest'}`;
  }).join('\n');

  const systemPrompt = `${athleteContext(plan)}

You are doing a quick mid-week check of the week on screen.
- The layout below may already be the coach's agreed plan for this week (see "Agreed this week"). Respect it and its reasons. Only suggest moving something if a session was missed, a shift clashes, or the traffic lights show a red clash.
- The app's traffic lights already check day-to-day load. If they are all green, do not invent load problems.
- Tests need freshness: the AnT test wants two easy days before it.
- Never suggest cramming a missed session in; leave it missed.
Reply with 1-3 short, specific lines starting with "• ". If the week is on track, say so in one line and add at most one tip. No preamble, no sign-off, no markdown.`;

  const user = `Week ${wkIdx + 1} (${plan.weeks[wkIdx]?.phase || ''}). Today is ${DAY_NAMES[Math.min(Math.max(dayIdx, 0), 6)]}.
Shifts and commitments: ${shifts?.trim() || 'not given'}

Current layout:
${days}

Unassigned (deliberately left out this week unless noted): ${unassigned.length ? unassigned.map(line).join('; ') : 'none'}

Traffic lights: ${lights || 'not available'}

Agreed this week: ${proposal && proposal.status === 'approved'
    ? `${proposal.summary || ''} Changes: ${(proposal.changes || []).join('; ')}. Reason: ${proposal.review || ''}`
    : 'nothing beyond the recommended plan'}

Any past session not marked DONE was probably missed. What should I do with the rest of this week?`;

  try {
    return await callClaude([{ role: 'user', content: user }], systemPrompt);
  } catch (err) {
    console.error('Week check error:', err);
    return 'Couldn\'t reach the coach right now. Try again in a moment.';
  }
}
