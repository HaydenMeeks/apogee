import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ── Auth ──────────────────────────────────────────────────
export const signUp = (email, password) =>
  supabase.auth.signUp({ email, password });

export const signIn = (email, password) =>
  supabase.auth.signInWithPassword({ email, password });

export const signOut = () => supabase.auth.signOut();

export const getSession = () => supabase.auth.getSession();

// ── Plan ──────────────────────────────────────────────────
export async function loadPlanFromDB(userId) {
  const { data, error } = await supabase
    .from('plans')
    .select('plan_data')
    .eq('user_id', userId)
    .single();
  if (error) return null;
  return data?.plan_data || null;
}

export async function savePlanToDB(userId, planData) {
  const { error } = await supabase
    .from('plans')
    .upsert({ user_id: userId, plan_data: planData, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' });
  return !error;
}

// ── Completions ───────────────────────────────────────────
export async function loadCompletionsFromDB(userId) {
  const { data, error } = await supabase
    .from('completions')
    .select('*')
    .eq('user_id', userId);
  if (error || !data) return {};
  const result = {};
  data.forEach(row => {
    result[`${row.week_idx}_${row.session_id}`] = {
      done: row.done,
      time: row.time_logged || '',
      dist: row.dist_logged || '',
      notes: (() => { try { const p = JSON.parse(row.notes); return p.notes||''; } catch(e) { return row.notes||''; } })(),
      vestWeight: (() => { try { const p = JSON.parse(row.notes); return p.vestWeight||''; } catch(e) { return ''; } })(),
      vestVert: (() => { try { const p = JSON.parse(row.notes); return p.vestVert||''; } catch(e) { return ''; } })(),
    };
  });
  return result;
}

export async function saveCompletionToDB(userId, weekIdx, sessionId, data) {
  const { error } = await supabase
    .from('completions')
    .upsert({
      user_id: userId,
      week_idx: weekIdx,
      session_id: sessionId,
      done: data.done,
      time_logged: data.time || null,
      dist_logged: data.dist || null,
      notes: data.vestWeight || data.vestVert
        ? JSON.stringify({ notes: data.notes||'', vestWeight: data.vestWeight||'', vestVert: data.vestVert||'' })
        : data.notes || null,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,week_idx,session_id' });
  return !error;
}

export async function deleteCompletionFromDB(userId, weekIdx, sessionId) {
  const { error } = await supabase
    .from('completions')
    .delete()
    .eq('user_id', userId)
    .eq('week_idx', weekIdx)
    .eq('session_id', sessionId);
  return !error;
}

// ── Gym Logs ──────────────────────────────────────────────
export async function loadGymLogsFromDB(userId) {
  const { data, error } = await supabase
    .from('gym_logs')
    .select('*')
    .eq('user_id', userId);
  if (error || !data) return {};
  const result = {};
  data.forEach(row => {
    result[`${row.week_idx}_${row.session_id}`] = row.log_data;
  });
  return result;
}

export async function saveGymLogToDB(userId, weekIdx, sessionId, logData) {
  const { error } = await supabase
    .from('gym_logs')
    .upsert({
      user_id: userId,
      week_idx: weekIdx,
      session_id: sessionId,
      log_data: logData,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,week_idx,session_id' });
  return !error;
}

// ── History ───────────────────────────────────────────────
export async function loadHistoryFromDB(userId) {
  const { data, error } = await supabase
    .from('session_history')
    .select('*')
    .eq('user_id', userId)
    .order('logged_at', { ascending: false })
    .limit(200);
  if (error || !data) return [];
  return data.map(row => ({
    id: row.id,
    type: row.exercises ? 'gym' : 'run',
    workout: row.workout_name,
    sessionType: row.session_type,
    date: row.logged_at,
    time: row.time_logged,
    dist: row.dist_logged,
    notes: row.notes,
    exercises: row.exercises,
  }));
}

export async function saveHistoryEntryToDB(userId, entry) {
  const { error } = await supabase
    .from('session_history')
    .insert({
      user_id: userId,
      workout_name: entry.workout,
      session_type: entry.sessionType,
      logged_at: entry.date,
      time_logged: entry.time || null,
      dist_logged: entry.dist || null,
      notes: entry.notes || null,
      exercises: entry.exercises || null,
    });
  return !error;
}

// ── Exercise History ──────────────────────────────────────────────────────────
export async function saveExerciseHistoryToDB(userId, exerciseName, sets, weekIdx, sessionId, notes = '') {
  const { data, error } = await supabase
    .from('exercise_history')
    .insert({
      user_id: userId,
      exercise_name: exerciseName,
      sets: sets, // [{set:1, reps:'8', kg:80}, ...]
      week_idx: weekIdx,
      session_id: sessionId,
      notes,
      logged_at: new Date().toISOString(),
    })
    .select('id').single();
  if (error) { console.error('exercise_history save error:', error); return null; }
  return data?.id || null;
}

export async function loadExerciseHistoryFromDB(userId, exerciseName, limit = 3) {
  const { data, error } = await supabase
    .from('exercise_history')
    .select('*')
    .eq('user_id', userId)
    .eq('exercise_name', exerciseName)
    .order('logged_at', { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  return data.map(row => ({
    id: row.id,
    exerciseName: row.exercise_name,
    date: row.logged_at,
    sets: row.sets,
    weekIdx: row.week_idx,
    notes: row.notes,
  }));
}

export async function deleteHistoryEntryFromDB(userId, entryId) {
  const { error } = await supabase
    .from('session_history')
    .delete()
    .eq('id', entryId)
    .eq('user_id', userId);
  if (error) console.error('deleteHistoryEntry error:', error);
}

// ── Coach proposals (written by the Sunday review, approved in the app) ──
export async function loadProposalForWeek(userId, weekIdx) {
  const { data, error } = await supabase
    .from('coach_proposals')
    .select('*')
    .eq('user_id', userId)
    .eq('week_idx', weekIdx)
    .order('created_at', { ascending: false })
    .limit(1);
  if (error || !data?.length) return null;
  return data[0];
}

export async function decideProposalInDB(userId, id, status) {
  const { error } = await supabase
    .from('coach_proposals')
    .update({ status, decided_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('id', id);
  return !error;
}

// ── Week notes (shifts and commitments for a week) ──
export async function loadWeekNote(userId, weekIdx) {
  const { data, error } = await supabase
    .from('week_notes')
    .select('shifts')
    .eq('user_id', userId)
    .eq('week_idx', weekIdx)
    .maybeSingle();
  if (error) return null;
  return data?.shifts ?? '';
}

export async function saveWeekNote(userId, weekIdx, shifts) {
  const { error } = await supabase
    .from('week_notes')
    .upsert({ user_id: userId, week_idx: weekIdx, shifts, updated_at: new Date().toISOString() },
      { onConflict: 'user_id,week_idx' });
  return !error;
}

// ── Activities synced from COROS (by the scheduled sync), assigned in the app ──
export async function loadInboxActivities(userId, sinceISO) {
  const { data, error } = await supabase
    .from('activities')
    .select('*')
    .eq('user_id', userId)
    .is('assigned_session_id', null)
    .eq('dismissed', false)
    .gte('start_time', sinceISO)
    .order('start_time', { ascending: true });
  if (error || !data) return [];
  return data;
}

export async function assignActivityInDB(userId, id, weekIdx, sessionId) {
  const { error } = await supabase
    .from('activities')
    .update({ assigned_week: weekIdx, assigned_session_id: sessionId })
    .eq('user_id', userId)
    .eq('id', id);
  return !error;
}

export async function dismissActivityInDB(userId, id) {
  const { error } = await supabase
    .from('activities')
    .update({ dismissed: true })
    .eq('user_id', userId)
    .eq('id', id);
  return !error;
}

// ── Extra sessions (runs on top of the plan) ────────────────────────────────
// Stored in `activities` with assigned_session_id = 'extra' and the plan week index.
export async function loadExtraActivities(userId, weekIdx) {
  const { data, error } = await supabase
    .from('activities')
    .select('*')
    .eq('user_id', userId)
    .eq('assigned_session_id', 'extra')
    .eq('assigned_week', weekIdx)
    .eq('dismissed', false)
    .order('start_time', { ascending: true });
  if (error || !data) return [];
  return data;
}

export async function unassignActivityInDB(userId, id) {
  const { error } = await supabase
    .from('activities')
    .update({ assigned_week: null, assigned_session_id: null, dismissed: false })
    .eq('user_id', userId)
    .eq('id', id);
  return !error;
}

// Unticking a session sends any COROS run linked to it back to the inbox.
export async function unassignActivityBySession(userId, weekIdx, sessionId) {
  const { error } = await supabase
    .from('activities')
    .update({ assigned_week: null, assigned_session_id: null })
    .eq('user_id', userId)
    .eq('assigned_week', weekIdx)
    .eq('assigned_session_id', sessionId);
  return !error;
}

export async function deleteManualActivityInDB(userId, id) {
  const { error } = await supabase
    .from('activities')
    .delete()
    .eq('user_id', userId)
    .eq('id', id)
    .eq('source', 'manual');
  return !error;
}

export async function addManualExtraInDB(userId, { weekIdx, name, distanceKm, durationSec }) {
  const { error } = await supabase.from('activities').insert({
    user_id: userId,
    source: 'manual',
    source_id: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())),
    start_time: new Date().toISOString(),
    distance_km: distanceKm || 0,
    duration_sec: durationSec || 0,
    name,
    assigned_week: weekIdx,
    assigned_session_id: 'extra',
  });
  return !error;
}
