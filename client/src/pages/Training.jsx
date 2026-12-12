import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import MuscleHighlight from '../components/MuscleHighlight';
import Sheet from '../components/Sheet';
import {
  saveSet as idbSaveSet,
  updateSet as idbUpdateSet,
  triggerSync,
  flushSync,
  pendingCount,
  clearSyncedForSession,
  stopSync,
} from '../localSetStore';

// ─── Offline exercise library ────────────────────────────────
import EXERCISE_LIB from '../data/exerciseLibrary';
function getExerciseLib() {
  return EXERCISE_LIB || {};
}

// ─── localStorage persistence for in-progress sessions ──────
const SESSION_KEY = 'earned_active_session';
function saveSession(state) {
  try { localStorage.setItem(SESSION_KEY, JSON.stringify(state)); } catch {}
}
function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function clearSession() {
  try { localStorage.removeItem(SESSION_KEY); } catch {}
}

// ─── Timer helpers (timestamp-based, survives lock screen) ───
function useTimestamp(startedAt) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!startedAt) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, 1000);
    const onVis = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVis); };
  }, [startedAt]);
  if (!startedAt) return 0;
  return Math.max(0, Math.floor((now - startedAt) / 1000));
}

function fmtTime(secs) {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// ─── Constants ───────────────────────────────────────────────
const COMPOUND_EXERCISES = new Set([
  'Barbell Back Squat', 'Smith Machine Squat', 'Barbell Bench Press', 'Conventional Deadlift',
  'Romanian Deadlift', 'Standing Overhead Press', 'Barbell Row',
  'Leg Press', 'Bulgarian Split Squat', 'Incline Dumbbell Press',
  'Pull-Up', 'Hip Thrust', 'Dips', 'Chest Press Machine',
  'Chest-Supported Row Machine', 'Shoulder Press Machine',
  'Assisted Pull-Up Machine', 'Cable Pull-Through', 'Hip Thrust Machine',
]);

const ACTIVITY_TYPES = [
  { id: 'swimming', label: 'Swim', color: 'var(--drinks)' },
  { id: 'running', label: 'Run', color: 'var(--cal)' },
  { id: 'cycling', label: 'Cycle', color: 'var(--carbs)' },
  { id: 'hiking', label: 'Hike', color: 'var(--fiber)' },
  { id: 'rowing', label: 'Rowing', color: 'var(--protein)' },
  { id: 'treadmill', label: 'Treadmill', color: 'var(--cal)' },
  { id: 'elliptical', label: 'Elliptical', color: 'var(--fat)' },
  { id: 'stair_machine', label: 'Stair machine', color: 'var(--carbs)' },
  { id: 'cycling_machine', label: 'Cycling machine', color: 'var(--fiber)' },
];

const GYM_CARDIO_TYPES = [
  { id: 'Rowing', label: 'Rowing' },
  { id: 'Treadmill', label: 'Treadmill' },
  { id: 'Elliptical', label: 'Elliptical' },
  { id: 'Stair machine', label: 'Stair machine' },
  { id: 'Cycling machine', label: 'Cycling machine' },
];

// ─── Main component ─────────────────────────────────────────
export default function Training() {
  const navigate = useNavigate();
  const [screen, setScreen] = useState('home'); // home | workout | progression | complete
  const [data, setData] = useState(null);
  const [volume, setVolume] = useState(null);
  const [loading, setLoading] = useState(true);

  // Active workout state
  const [session, setSession] = useState(null);
  const [sessionSets, setSessionSets] = useState({});
  const [startedAt, setStartedAt] = useState(null);
  const [completedExercises, setCompletedExercises] = useState(new Set());

  // Rest timer
  const [restStartedAt, setRestStartedAt] = useState(null);
  const [restDuration, setRestDuration] = useState(150);
  const [restExerciseName, setRestExerciseName] = useState('');

  // In-session cardio
  const [sessionCardio, setSessionCardio] = useState([]);
  const [showCardioAdd, setShowCardioAdd] = useState(false);

  // Cancel confirmation
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);

  // Slot system: which exercise is currently active (expanded for logging)
  const [activeExId, setActiveExId] = useState(null);
  // Skip confirm dialog state: { targetExId, currentExName }
  const [skipConfirm, setSkipConfirm] = useState(null);
  // Bench-occupied swap picker
  const [showBenchSwap, setShowBenchSwap] = useState(false);
  // Running-long warning dismissed
  const [runningLongDismissed, setRunningLongDismissed] = useState(false);

  // "Train anyway" override (weekly cap)
  const [showTrainAnywayConfirm, setShowTrainAnywayConfirm] = useState(false);

  // Sheets
  const [detailExercise, setDetailExercise] = useState(null);
  const [swapExercise, setSwapExercise] = useState(null);
  // Exercises added by hand during the session, beyond the template's slots.
  const [addedExercises, setAddedExercises] = useState([]);
  const [showAddExercise, setShowAddExercise] = useState(false);
  const [progExercise, setProgExercise] = useState(null);
  const [activitySheetOpen, setActivitySheetOpen] = useState(false);

  // Exercise swaps: { oldExerciseId: { exercise_id, name, sets, reps } }
  const [swappedExercises, setSwappedExercises] = useState({});

  // Completion data
  const [completionData, setCompletionData] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // Gather pending exercise IDs from IndexedDB to protect catch-up engine
      let pendingExIds = [];
      try {
        const { getPendingSets } = await import('../localSetStore');
        const pending = await getPendingSets();
        pendingExIds = [...new Set(pending.map(s => s.exercise_id))];
      } catch {}
      const [t, v] = await Promise.all([api.getTraining(pendingExIds), api.getVolumeSummary()]);
      setData(t);
      setVolume(v);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Restore in-progress session from localStorage
  useEffect(() => {
    const saved = loadSession();
    if (saved && saved.session) {
      setSession(saved.session);
      setSessionSets(saved.sets || {});
      setStartedAt(saved.startedAt);
      setCompletedExercises(new Set(saved.completedExercises || []));
      setSessionCardio(saved.cardio || []);
      setSwappedExercises(saved.swaps || {});
      setAddedExercises(saved.added || []);
      setScreen('workout');
    }
  }, []);

  // Persist session state to localStorage on every change
  useEffect(() => {
    if (session) {
      saveSession({
        session,
        sets: sessionSets,
        startedAt,
        completedExercises: [...completedExercises],
        cardio: sessionCardio,
        swaps: swappedExercises,
        added: addedExercises,
      });
    }
  }, [session, sessionSets, startedAt, completedExercises, sessionCardio, swappedExercises, addedExercises]);

  // Auto-advance to next slot when all sets of current exercise are done
  useEffect(() => {
    if (!session || !data?.next_workout || !activeExId) return;
    const exSets = sessionSets[activeExId] || [];
    const allDone = exSets.length > 0 && exSets.every(s => s.done);
    if (!allDone) return;

    const exercises = data.next_workout.exercises.sort((a, b) => (a.slot || 0) - (b.slot || 0));
    const currentIdx = exercises.findIndex(e => e.exercise_id === activeExId);
    // Find next unfinished exercise
    for (let i = currentIdx + 1; i < exercises.length; i++) {
      const nextEx = exercises[i];
      if (!nextEx.exercise_id) continue;
      const nextSets = sessionSets[nextEx.exercise_id] || [];
      const nextDone = nextSets.length > 0 && nextSets.every(s => s.done);
      if (!nextDone) {
        setActiveExId(nextEx.exercise_id);
        return;
      }
    }
  }, [session, sessionSets, activeExId, data]);

  const elapsedSecs = useTimestamp(startedAt);
  const restSecs = useTimestamp(restStartedAt);
  const restRemaining = restStartedAt ? Math.max(0, restDuration - restSecs) : 0;

  // Auto-dismiss rest timer when complete (quiet visual, no auto-clear for 3s)
  useEffect(() => {
    if (restStartedAt && restRemaining <= 0) {
      const timeout = setTimeout(() => setRestStartedAt(null), 3000);
      return () => clearTimeout(timeout);
    }
  }, [restStartedAt, restRemaining]);

  if (loading && !data) return <LoadingState />;
  if (!data) return <div className="p-4 text-center text-tx-3 text-sm">Could not load training data</div>;

  const { next_workout, last_numbers } = data;

  // ─── Handlers ────────────────────────────────────────────
  async function handleStartWorkout() {
    const result = await api.startSession();
    const newSession = result;
    setSession(newSession);
    setStartedAt(Date.now());
    setCompletedExercises(new Set());
    setSessionCardio([]);
    setSwappedExercises({});

    // Initialize all sets from prescription, pre-filling from last session
    // Apply load suggestions (stalled-load detector) to pre-fill suggested weight
    const suggestions = data.load_suggestions || {};
    const initial = {};
    for (const ex of next_workout.exercises) {
      if (!ex.exercise_id) continue;
      const last = last_numbers[ex.exercise_id] || [];
      const suggestion = suggestions[ex.exercise_id];
      const sets = [];
      for (let s = 1; s <= ex.sets; s++) {
        const prev = last.find(l => l.set_number === s);
        let prefillWeight = prev?.weight_kg != null ? String(prev.weight_kg) : '';
        if (suggestion) prefillWeight = String(suggestion.suggestedWeight);
        // Seed barbell bench press at 30 kg when no history exists
        if (!prefillWeight && ex.name === 'Barbell Bench Press') prefillWeight = '30';
        sets.push({
          set_number: s,
          weight_kg: prefillWeight,
          reps: prev?.reps != null ? String(prev.reps) : '',
          done: false,
        });
      }
      initial[ex.exercise_id] = sets;
    }
    setSessionSets(initial);
    setScreen('workout');
  }

  function handleResumeWorkout() {
    setScreen('workout');
  }

  function handleSetChange(exId, setNum, field, value) {
    setSessionSets(prev => {
      const exSets = (prev[exId] || []).map(s =>
        s.set_number === setNum ? { ...s, [field]: value, done: false } : s
      );
      return { ...prev, [exId]: exSets };
    });
  }

  async function handleCompleteSet(exId, setNum, exName, slot) {
    if (!session) return;
    const exSets = sessionSets[exId] || [];
    const set = exSets.find(s => s.set_number === setNum);
    if (!set) return;

    const weight = parseFloat(set.weight_kg) || 0;
    const reps = parseInt(set.reps) || 0;

    // Local-first: write to IndexedDB, then trigger async server sync
    let clientUuid = set.client_uuid;
    try {
      if (clientUuid) {
        // Re-logging same set (weight/reps changed) — update existing record
        await idbUpdateSet(clientUuid, { weight_kg: weight, reps, set_number: setNum });
      } else {
        // New set — save locally (includes slot for swap tracking)
        const record = await idbSaveSet(session.session_id, {
          exercise_id: exId,
          set_number: setNum,
          weight_kg: weight,
          reps,
          slot: slot || null,
        });
        clientUuid = record.client_uuid;
      }
    } catch (e) {
      console.error('IndexedDB save failed:', e);
    }

    // Mark done in UI state (with client_uuid for tracking)
    setSessionSets(prev => {
      const exSets = (prev[exId] || []).map(s =>
        s.set_number === setNum ? { ...s, done: true, synced: false, client_uuid: clientUuid } : s
      );
      return { ...prev, [exId]: exSets };
    });

    // Fire-and-forget server sync (retries automatically on failure)
    triggerSync().then(() => {
      // Mark synced in UI state
      setSessionSets(prev => {
        const exSets = (prev[exId] || []).map(s =>
          s.client_uuid === clientUuid ? { ...s, synced: true } : s
        );
        return { ...prev, [exId]: exSets };
      });
    }).catch(() => {});

    // Start rest timer — compounds 2–3 min, accessories 60–90 s
    const exerciseData = next_workout.exercises.find(e => e.exercise_id === exId);
    const restSecs = exerciseData?.rest_seconds || (COMPOUND_EXERCISES.has(exName) ? 150 : 75);
    setRestDuration(restSecs);
    setRestStartedAt(Date.now());
    setRestExerciseName(exName);
  }

  function handleAddSet(exId) {
    setSessionSets(prev => {
      const exSets = [...(prev[exId] || [])];
      const nextNum = exSets.length + 1;
      const lastSet = exSets[exSets.length - 1];
      return {
        ...prev,
        [exId]: [...exSets, {
          set_number: nextNum,
          weight_kg: lastSet?.weight_kg || '',
          reps: lastSet?.reps || '',
          done: false,
        }],
      };
    });
  }

  function handleDeleteSet(exId, setNum) {
    setSessionSets(prev => {
      const exSets = (prev[exId] || []);
      if (exSets.length <= 1) return prev;
      const filtered = exSets.filter(s => s.set_number !== setNum);
      const resequenced = filtered.map((s, i) => ({ ...s, set_number: i + 1 }));
      return { ...prev, [exId]: resequenced };
    });
  }

  /**
   * Add an exercise that isn't in today's template.
   *
   * Sets are stored against an exercise_id and synced on their own, so an
   * added exercise needs no session_exercises row to be logged — it behaves
   * like any other slot from here on. Slots are numbered past the template's
   * last so ordering and the skip-ahead confirm keep working.
   */
  function handleAddExercise(exercise) {
    setShowAddExercise(false);
    if (!exercise?.id) return;
    const templateMax = Math.max(
      0,
      ...(next_workout?.exercises || []).map(e => e.slot || 0),
      ...addedExercises.map(e => e.slot || 0),
    );
    const entry = {
      exercise_id: exercise.id,
      name: exercise.name,
      sets: 3,
      reps: '8-12',
      slot: templateMax + 1,
      is_bonus: false,
      is_added: true,
    };
    setAddedExercises(prev => (prev.some(e => e.exercise_id === exercise.id) ? prev : [...prev, entry]));
    setSessionSets(prev => (
      prev[exercise.id]
        ? prev
        : { ...prev, [exercise.id]: Array.from({ length: 3 }, (_, i) => ({ set_number: i + 1, weight_kg: '', reps: '', done: false })) }
    ));
    setActiveExId(exercise.id);
  }

  /** Remove an added exercise, as long as nothing has been logged against it. */
  function handleRemoveAdded(ex) {
    const logged = (sessionSets[ex.exercise_id] || []).some(s => s.done);
    if (logged) return;
    setAddedExercises(prev => prev.filter(e => e.exercise_id !== ex.exercise_id));
    setSessionSets(prev => {
      const updated = { ...prev };
      delete updated[ex.exercise_id];
      return updated;
    });
    setActiveExId(prev => (prev === ex.exercise_id ? null : prev));
  }

  async function handleSwapExercise(oldEx, newExName) {
    // Look up the new exercise by name to get its ID
    let newExId = null;
    try {
      const allExercises = await api.getExercises();
      const found = allExercises.find(e => e.name === newExName);
      if (found) newExId = found.id;
    } catch {}

    // Use the original template exercise ID as the swap map key
    const originalId = oldEx._originalId || oldEx.exercise_id;
    const currentId = oldEx.exercise_id;
    const effectiveNewId = newExId || `swap_${Date.now()}`;
    const slot = oldEx.slot;

    // If swapping back to the original template exercise, remove the swap entry
    const originalTemplateEx = next_workout.exercises.find(e => e.exercise_id === originalId);
    if (originalTemplateEx && newExName === originalTemplateEx.name) {
      setSwappedExercises(prev => {
        const updated = { ...prev };
        delete updated[originalId];
        return updated;
      });
      // Notify server: slot reverts to planned exercise
      if (session && slot) {
        api.swapExercise(session.session_id, { slot, actual_exercise_id: originalId }).catch(() => {});
      }
      // Restore sets for original exercise
      const oldSets = sessionSets[currentId] || [];
      const restoredSets = [];
      for (let s = 1; s <= (oldEx.sets || 3); s++) {
        const existing = oldSets.find(os => os.set_number === s && !os.done);
        restoredSets.push({ set_number: s, weight_kg: existing?.weight_kg || '', reps: existing?.reps || '', done: false });
      }
      setSessionSets(prev => {
        const updated = { ...prev };
        const doneSets = (prev[currentId] || []).filter(s => s.done);
        if (doneSets.length > 0) updated[currentId] = doneSets;
        else delete updated[currentId];
        updated[originalId] = restoredSets;
        return updated;
      });
      setSwapExercise(null);
      return;
    }

    // Record the swap against the original template ID
    setSwappedExercises(prev => ({
      ...prev,
      [originalId]: { exercise_id: effectiveNewId, name: newExName, sets: oldEx.sets, reps: oldEx.reps },
    }));

    // Notify server: slot now has a different exercise
    if (session && slot && newExId) {
      api.swapExercise(session.session_id, { slot, actual_exercise_id: newExId }).catch(() => {});
    }

    // Initialize sets for the new exercise, carrying over prescribed sets/reps
    const oldSets = sessionSets[currentId] || [];
    const newSets = [];
    for (let s = 1; s <= (oldEx.sets || 3); s++) {
      const existing = oldSets.find(os => os.set_number === s && !os.done);
      newSets.push({
        set_number: s,
        weight_kg: existing?.weight_kg || '',
        reps: existing?.reps || '',
        done: false,
      });
    }

    setSessionSets(prev => {
      const updated = { ...prev };
      // Keep already-logged (done) sets under the previous ID for the server record
      const doneSets = (prev[currentId] || []).filter(s => s.done);
      if (doneSets.length > 0) {
        updated[currentId] = doneSets;
      } else {
        delete updated[currentId];
      }
      updated[effectiveNewId] = newSets;
      return updated;
    });

    setSwapExercise(null);
  }

  /**
   * Log cardio against the session.
   *
   * This used to await the server and add to the list only on success, with an
   * empty catch commented "offline fallback" — there was no fallback. Any
   * failed request dropped the cardio silently, so the button looked dead and
   * pressing it again did nothing again. Add locally first, then sync; a
   * failure keeps the entry and retries when the workout is finished.
   */
  async function handleAddCardio(type, durationMin) {
    if (!session) return;
    setShowCardioAdd(false);
    const tempId = `local_${Date.now()}`;
    setSessionCardio(prev => [...prev, { id: tempId, type, duration_min: durationMin, synced: false }]);
    try {
      const result = await api.addSessionCardio(session.session_id, { type, duration_min: durationMin });
      setSessionCardio(prev => prev.map(c => (c.id === tempId ? { ...c, id: result.id, synced: true } : c)));
    } catch (err) {
      console.error('Cardio sync failed, kept locally and will retry on finish:', err);
    }
  }

  /** Push any cardio that never reached the server. Returns what is still unsynced. */
  async function flushPendingCardio() {
    if (!session) return [];
    const pending = sessionCardio.filter(c => c.synced === false);
    const stillPending = [];
    for (const c of pending) {
      try {
        const result = await api.addSessionCardio(session.session_id, {
          type: c.type, duration_min: c.duration_min,
        });
        setSessionCardio(prev => prev.map(x => (x.id === c.id ? { ...x, id: result.id, synced: true } : x)));
      } catch {
        stillPending.push(c);
      }
    }
    return stillPending;
  }

  async function handleRemoveCardio(cardioId) {
    if (!session) return;
    // A local-only entry was never on the server, so there is nothing to delete.
    if (!String(cardioId).startsWith('local_')) {
      try {
        await api.removeSessionCardio(session.session_id, cardioId);
      } catch {}
    }
    setSessionCardio(prev => prev.filter(c => c.id !== cardioId));
  }

  async function handleFinishWorkout() {
    if (!session) return;
    const duration = startedAt ? Math.round((Date.now() - startedAt) / 60000) : 60;

    let totalSets = 0;
    let totalVolume = 0;
    for (const exSets of Object.values(sessionSets)) {
      for (const s of exSets) {
        if (s.done) {
          totalSets++;
          totalVolume += (parseFloat(s.weight_kg) || 0) * (parseInt(s.reps) || 0);
        }
      }
    }

    // Flush all pending sets to server before completing the session
    try {
      await flushSync();
    } catch {}

    // Check for remaining unsynced sets — warn but don't block
    const remaining = await pendingCount();
    if (remaining > 0) {
      console.warn(`Finishing workout with ${remaining} unsynced sets — sync will continue in background`);
    }

    // Last chance for any cardio that failed to reach the server when it was
    // added — better here than losing it when the session state is cleared.
    const unsyncedCardio = await flushPendingCardio();
    if (unsyncedCardio.length) {
      console.error(`${unsyncedCardio.length} cardio entr(ies) could not be saved to the server.`);
    }

    try {
      const result = await api.completeSession(session.session_id, duration);
      setCompletionData({
        workout: next_workout,
        duration,
        totalSets,
        totalVolume: Math.round(totalVolume),
        nextType: result.next_type,
        gymThisWeek: (data.week_gym_sessions || 0) + 1,
        cardio: sessionCardio,
        corePlanned: result.core_planned,
        coreCompleted: result.core_completed,
        swapCount: result.swap_count || 0,
        missedExercises: result.missed_exercises || [],
      });
    } catch {
      setCompletionData({
        workout: next_workout,
        duration,
        totalSets,
        totalVolume: Math.round(totalVolume),
        nextType: null,
        gymThisWeek: (data.week_gym_sessions || 0) + 1,
        cardio: sessionCardio,
        corePlanned: null,
        coreCompleted: null,
        missedExercises: [],
      });
    }

    // Clean up synced sets from IndexedDB (keep any still pending for retry)
    try {
      await clearSyncedForSession(session.session_id);
    } catch {}

    stopSync();
    clearSession();
    setSession(null);
    setSessionSets({});
    setStartedAt(null);
    setRestStartedAt(null);
    setSessionCardio([]);
    setScreen('complete');
  }

  async function handleCancelWorkout() {
    if (!session) return;
    try {
      await api.cancelSession(session.session_id);
    } catch { /* offline */ }
    clearSession();
    setSession(null);
    setSessionSets({});
    setStartedAt(null);
    setRestStartedAt(null);
    setSessionCardio([]);
    setShowCancelConfirm(false);
    setScreen('home');
    load();
  }

  async function handleDiscardStale() {
    const activeSession = data?.active_session;
    if (!activeSession) return;
    try {
      await api.cancelSession(activeSession.session_id);
    } catch {}
    clearSession();
    setSession(null);
    setSessionSets({});
    setStartedAt(null);
    load();
  }

  async function handleFinishStale() {
    const activeSession = data?.active_session;
    if (!activeSession) return;
    // Complete it with whatever was logged
    try {
      const elapsedMin = Math.round(activeSession.elapsed_hours * 60);
      await api.completeSession(activeSession.session_id, Math.min(elapsedMin, 120));
    } catch {}
    clearSession();
    setSession(null);
    setSessionSets({});
    setStartedAt(null);
    load();
  }

  function handleBackToHome() {
    setScreen('home');
    setCompletionData(null);
    load();
  }

  // ─── First-run equipment skip handler ─────────────────────
  async function handleSkipEquipment() {
    try {
      // Send empty update to mark equipment as set without changing defaults
      await api.updateEquipment({});
      load();
    } catch {}
  }

  // ─── Render ──────────────────────────────────────────────
  if (screen === 'complete' && completionData) {
    return <CompleteScreen data={completionData} allData={data} onBack={handleBackToHome} />;
  }

  if (screen === 'workout' && session) {
    // Apply swaps to exercise list
    const effectiveExercises = [...next_workout.exercises, ...addedExercises].map(ex => {
      const swap = swappedExercises[ex.exercise_id];
      if (swap) return { ...ex, exercise_id: swap.exercise_id, name: swap.name, _originalId: ex.exercise_id };
      return ex;
    }).sort((a, b) => (a.slot || 0) - (b.slot || 0));

    // "Main lifts" means the core prescription only — used for the counters,
    // never for rendering. A bonus is optional by definition, so counting it
    // made the header read "4 of 5" on a session with everything required
    // already done; an exercise added by hand is extra for the same reason.
    const coreExercises = effectiveExercises.filter(ex => !ex.is_bonus && !ex.is_added);

    const isExDone = (ex) => {
      const s = sessionSets[ex.exercise_id] || [];
      return s.length > 0 && s.every(x => x.done);
    };

    const coreCount = coreExercises.length;
    const coreDoneCount = coreExercises.filter(ex => ex.exercise_id && isExDone(ex)).length;

    // Determine which exercise should be active (first non-done). Searched over
    // everything, not just core, so a bonus can take focus once the main work
    // is finished.
    const currentActive = activeExId || (() => {
      const firstUnfinished = effectiveExercises.find(ex => ex.exercise_id && !isExDone(ex));
      return firstUnfinished?.exercise_id || effectiveExercises[0]?.exercise_id;
    })();

    // Auto-advance: after completing all sets of the active exercise, move to next
    const activeEx = effectiveExercises.find(e => e.exercise_id === currentActive);
    const activeSets = sessionSets[currentActive] || [];
    const activeAllDone = activeSets.length > 0 && activeSets.every(s => s.done);

    // Time budget calculation. Counts core only, to match the "main lifts"
    // wording beside it; the estimate below still includes bonus time, since
    // that time is real.
    const liftsToGo = coreExercises.filter(ex => ex.exercise_id && !isExDone(ex)).length;
    const estimateRemaining = (() => {
      let total = 0;
      for (const ex of effectiveExercises) {
        if (!ex.exercise_id) continue;
        const exSets = sessionSets[ex.exercise_id] || [];
        const allDone = exSets.length > 0 && exSets.every(s => s.done);
        if (allDone) continue;
        const undone = exSets.filter(s => !s.done).length || ex.sets || 3;
        const rest = ex.rest_seconds || (COMPOUND_EXERCISES.has(ex.name) ? 150 : 75);
        total += undone * (30 + rest) + 60; // 30s working time per set + rest + 60s setup
      }
      return Math.round(total / 60);
    })();
    const projectedFinish = startedAt ? Math.round((Date.now() - startedAt) / 60000) + estimateRemaining : estimateRemaining;
    const showRunningLong = projectedFinish > 55 && !runningLongDismissed;

    const isLastTenSecs = restRemaining > 0 && restRemaining <= 10;
    const isRestComplete = restStartedAt && restRemaining <= 0;

    // Handle clicking a collapsed slot
    function handleSlotTap(targetExId) {
      // A slot whose exercise name has no row in `exercises` arrives with no
      // id. Selecting it used to set the active exercise to undefined, which
      // blanked the card and left the skip dialog naming whatever was active
      // before — the Reverse Pec Deck bug. Refuse the tap instead.
      if (!targetExId) return;
      if (targetExId === currentActive) return;
      const targetEx = effectiveExercises.find(e => e.exercise_id === targetExId);
      // If the current active slot is ahead of the target, no confirm needed
      const currentSlot = activeEx?.slot || 0;
      const targetSlot = targetEx?.slot || 0;
      if (targetSlot <= currentSlot) {
        setActiveExId(targetExId);
        return;
      }
      // Jumping ahead — show skip confirm
      setSkipConfirm({ targetExId, currentExName: activeEx?.name || 'current exercise' });
    }

    return (
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-2.5 border-b border-hair flex-shrink-0">
          <button onClick={() => setScreen('home')} className="text-[15px] font-semibold text-tx-2 press-scale py-2">
            ‹ Train
          </button>
          <div className="text-center">
            <div className="text-[16px] font-bold font-num text-tx">{next_workout.label}</div>
            <div className="text-[12px] font-semibold text-tx-3">{coreDoneCount} of {coreCount} main lifts</div>
          </div>
          <span className="text-[14px] font-semibold font-num text-tx-2 w-[52px] text-right">{fmtTime(elapsedSecs)}</span>
        </div>

        {/* Time budget */}
        <div className="px-5 py-2 text-[12.5px] font-semibold text-tx-3 flex items-center justify-between border-b border-hair flex-shrink-0">
          <span>~{estimateRemaining} min left · {liftsToGo} lift{liftsToGo !== 1 ? 's' : ''} to go</span>
        </div>

        {/* Running-long warning */}
        {showRunningLong && (
          <div className="mx-4 mt-2 px-4 py-2.5 rounded-[12px] text-[12.5px] text-tx-2 flex items-center justify-between" style={{ background: 'color-mix(in oklab, var(--cal) 12%, var(--bg))' }}>
            <span>Running long — consider skipping cardio today.</span>
            <button onClick={() => setRunningLongDismissed(true)} className="text-tx-3 text-[14px] ml-2 press-scale">✕</button>
          </div>
        )}

        {/* Exercise cards */}
        <div className="flex-1 overflow-y-auto px-4 pt-3 pb-32" style={{ WebkitOverflowScrolling: 'touch' }}>
          <div className="flex flex-col gap-3">
            {/* Equipment notes */}
            {data.equipment_notes?.length > 0 && (
              <div className="rounded-[14px] px-4 py-2.5" style={{ background: 'var(--card-2)' }}>
                <div className="text-[11.5px] font-bold text-tx-3 uppercase tracking-wider mb-1">Equipment notes</div>
                {data.equipment_notes.map((note, i) => (
                  <div key={i} className="text-[12.5px] text-tx-2 leading-[1.5]">{note}</div>
                ))}
              </div>
            )}

            {/* Bench-occupied swap button (Upper A only, slot 1) */}
            {next_workout.bench_swap_options && !swappedExercises[coreExercises[0]?.exercise_id] && (
              <button
                onClick={() => setShowBenchSwap(true)}
                className="h-[40px] rounded-[12px] border border-dashed border-hair text-[13px] font-semibold text-tx-2 press-scale"
              >
                Station busy? Swap bench press →
              </button>
            )}

            {/* Core exercises */}
            {effectiveExercises.map((ex, i) => {
              const isActive = ex.exercise_id === currentActive;
              const exSets = sessionSets[ex.exercise_id] || [];
              const allDone = exSets.length > 0 && exSets.every(s => s.done);
              const isCatchUp = ex.is_catchup;

              if (isCatchUp && i === 0) {
                // Show catch-up header before first catch-up exercise
                return (
                  <div key={`catchup-header-${ex.exercise_id}`}>
                    <div className="rounded-[14px] px-4 py-2.5 mb-3" style={{ background: 'var(--accent-surface)' }}>
                      <div className="text-[12.5px] font-bold text-points">Catch-up</div>
                      <div className="text-[11.5px] text-tx-2 mt-0.5">{ex.catchup_reason}</div>
                    </div>
                    {isActive ? (
                      <ExerciseCard
                        ex={ex} sets={exSets} last={last_numbers[ex.exercise_id] || []}
                        onSetChange={handleSetChange} onCompleteSet={handleCompleteSet}
                        onAddSet={handleAddSet} onDeleteSet={handleDeleteSet}
                        onDetail={setDetailExercise} onProg={setProgExercise} onSwap={setSwapExercise}
                        loadSuggestion={data.load_suggestions?.[ex.exercise_id]}
                      />
                    ) : (
                      <CollapsedExercise ex={ex} allDone={allDone} onTap={() => handleSlotTap(ex.exercise_id)} />
                    )}
                  </div>
                );
              }

              return isActive ? (
                <ExerciseCard
                  key={ex.exercise_id || i}
                  ex={ex} sets={exSets} last={last_numbers[ex.exercise_id] || []}
                  onSetChange={handleSetChange} onCompleteSet={handleCompleteSet}
                  onAddSet={handleAddSet} onDeleteSet={handleDeleteSet}
                  onDetail={setDetailExercise} onProg={setProgExercise} onSwap={setSwapExercise}
                />
              ) : (
                <CollapsedExercise
                  key={ex.exercise_id || `slot-${ex.slot}-${i}`}
                  ex={ex} allDone={allDone}
                  onTap={() => handleSlotTap(ex.exercise_id)}
                  onSwap={setSwapExercise}
                  onRemove={ex.is_added && !allDone ? handleRemoveAdded : undefined}
                />
              );
            })}

            <button
              onClick={() => setShowAddExercise(true)}
              className="w-full rounded-[20px] border border-dashed border-hair py-3.5 text-[14px] font-semibold text-tx-3 press-scale"
            >
              + Add exercise
            </button>

            {/* In-session cardio — always at the end */}
            <div className="mt-2">
              <div className="text-[12px] font-bold text-tx-3 uppercase tracking-wider mb-1.5 px-1">Cardio</div>
              <div className="text-[12px] text-tx-3 mb-2 px-1">Lifting first, cardio last. If you're out of time, this is what to cut.</div>
              {sessionCardio.length > 0 && (
                <div className="bg-card rounded-[20px] border border-hair p-4 mb-2">
                  {sessionCardio.map(c => (
                    <div key={c.id} className="flex items-center justify-between py-2">
                      <span className="text-[14px] text-tx-2">{c.type} · {c.duration_min} min</span>
                      <button onClick={() => handleRemoveCardio(c.id)} className="text-tx-3 text-[16px] press-scale">✕</button>
                    </div>
                  ))}
                </div>
              )}
              <button
                onClick={() => setShowCardioAdd(true)}
                className="h-[48px] w-full rounded-[14px] border border-dashed border-hair text-[14px] font-semibold text-tx-2 press-scale"
              >
                + Add cardio · 10 min default
              </button>
            </div>

            {/* Finish button */}
            <button
              onClick={handleFinishWorkout}
              className="h-[56px] rounded-[16px] text-[16.5px] font-bold press-scale mt-3"
              style={{ background: 'var(--points)', color: 'var(--accent-surface)' }}
            >
              Finish workout
            </button>

            {/* Cancel button */}
            <button
              onClick={() => setShowCancelConfirm(true)}
              className="h-[44px] text-[14px] font-semibold text-tx-3 press-scale mb-4"
            >
              Cancel workout
            </button>
          </div>
        </div>

        {/* Rest timer — docked above tab bar */}
        {restStartedAt && (
          <div
            className="fixed left-4 right-4 rounded-[18px] border border-hair p-3 px-4 flex items-center gap-3.5"
            style={{
              bottom: 'calc(68px + env(safe-area-inset-bottom))',
              background: 'var(--accent-surface)',
              boxShadow: '0 12px 32px -12px rgba(0,0,0,.5)',
              animation: 'popin .18s ease-out',
              zIndex: 40,
            }}
          >
            <div className="flex-none">
              <div className="text-[11px] font-bold text-tx-3 truncate max-w-[80px]">{restExerciseName || 'Rest'}</div>
              <div
                className="text-[26px] font-bold font-num leading-tight"
                style={{
                  color: isRestComplete ? 'var(--text-3)' : isLastTenSecs ? 'var(--cal)' : 'var(--points)',
                  transition: 'color 0.3s',
                }}
              >
                {isRestComplete ? 'Done' : fmtTime(restRemaining)}
              </div>
            </div>
            <div className="flex-[2] h-2 rounded-full overflow-hidden" style={{ background: 'var(--bg)' }}>
              <div
                className="h-full rounded-full"
                style={{
                  background: isLastTenSecs ? 'var(--cal)' : 'var(--points)',
                  width: isRestComplete ? '0%' : `${(restRemaining / restDuration) * 100}%`,
                  transition: 'width 1s linear',
                }}
              />
            </div>
            <button
              onClick={() => setRestStartedAt(null)}
              className="h-[44px] px-4 rounded-[12px] border border-hair bg-card text-[14px] font-bold text-tx-2 press-scale flex-shrink-0"
            >
              Skip
            </button>
          </div>
        )}

        {/* Cancel confirmation dialog */}
        {showCancelConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.5)' }}>
            <div className="bg-card rounded-[20px] p-6 mx-8 max-w-sm w-full">
              <h3 className="text-[17px] font-bold text-tx">Discard this session?</h3>
              {/* A generic "logged sets will be deleted" is easy to tap past.
                  Naming the count makes the cost of the tap concrete. */}
              <p className="text-[14px] text-tx-2 mt-2">
                {(() => {
                  const done = Object.values(sessionSets)
                    .reduce((n, arr) => n + arr.filter(s => s.done).length, 0);
                  return done > 0
                    ? `${done} logged set${done === 1 ? '' : 's'} will be permanently deleted. This cannot be undone.`
                    : 'Nothing has been logged yet, so nothing will be lost.';
                })()}
              </p>
              <div className="flex gap-3 mt-5">
                <button
                  onClick={() => setShowCancelConfirm(false)}
                  className="flex-1 h-[48px] rounded-[13px] border border-hair text-[15px] font-bold text-tx-2 press-scale"
                >
                  Keep going
                </button>
                <button
                  onClick={handleCancelWorkout}
                  className="flex-1 h-[48px] rounded-[13px] text-[15px] font-bold press-scale"
                  style={{ background: 'var(--danger)', color: 'white' }}
                >
                  Discard
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Cardio add sheet */}
        {showCardioAdd && <CardioAddSheet onAdd={handleAddCardio} onClose={() => setShowCardioAdd(false)} defaultMinutes={10} />}

        {/* Skip confirm dialog */}
        {skipConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.5)' }}>
            <div className="bg-card rounded-[20px] p-6 mx-8 max-w-sm w-full">
              <p className="text-[15px] text-tx">Skip {skipConfirm.currentExName}? It's the priority lift today.</p>
              <div className="flex gap-3 mt-5">
                <button
                  onClick={() => setSkipConfirm(null)}
                  className="flex-1 h-[48px] rounded-[13px] border border-hair text-[15px] font-bold text-tx-2 press-scale"
                >
                  Cancel
                </button>
                <button
                  onClick={() => { setActiveExId(skipConfirm.targetExId); setSkipConfirm(null); }}
                  className="flex-1 h-[48px] rounded-[13px] text-[15px] font-bold press-scale"
                  style={{ background: 'var(--points)', color: 'var(--accent-surface)' }}
                >
                  Skip
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Bench-occupied swap picker */}
        {showBenchSwap && next_workout.bench_swap_options && (
          <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.5)' }}>
            <div className="bg-card rounded-[20px] p-6 mx-8 max-w-sm w-full">
              <h3 className="text-[17px] font-bold text-tx">Station busy</h3>
              <p className="text-[14px] text-tx-2 mt-1">Choose a chest alternative:</p>
              <div className="flex flex-col gap-2 mt-4">
                {next_workout.bench_swap_options.map(name => (
                  <button
                    key={name}
                    onClick={() => {
                      const slot1Ex = coreExercises[0];
                      if (slot1Ex) handleSwapExercise(slot1Ex, name);
                      setShowBenchSwap(false);
                    }}
                    className="h-[48px] rounded-[13px] border border-hair text-[15px] font-semibold text-tx press-scale bg-card-2"
                  >
                    {name}
                  </button>
                ))}
                <button
                  onClick={() => setShowBenchSwap(false)}
                  className="h-[40px] text-[14px] font-semibold text-tx-3 press-scale mt-1"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Sheets */}
        {detailExercise && <ExerciseDetailSheet exerciseId={detailExercise.id || detailExercise} exerciseName={detailExercise.name} onClose={() => setDetailExercise(null)} />}
        {swapExercise && <SwapSheet exercise={swapExercise} originalName={swapExercise._originalId ? next_workout.exercises.find(e => e.exercise_id === swapExercise._originalId)?.name : null} onSwap={(subName) => handleSwapExercise(swapExercise, subName)} onClose={() => setSwapExercise(null)} />}
        {showAddExercise && (
          <AddExerciseSheet
            onPick={handleAddExercise}
            onClose={() => setShowAddExercise(false)}
            exclude={effectiveExercises.map(e => e.exercise_id).filter(Boolean)}
          />
        )}
        {progExercise && <ProgressionSheet exerciseId={progExercise} onClose={() => setProgExercise(null)} />}
      </div>
    );
  }

  // ─── Train Home ──────────────────────────────────────────
  const weekStrip = data.week_strip || [];
  const gymCount = data.week_gym_sessions || 0;
  const swimCount = data.week_swim_sessions || 0;
  const activeSession = data.active_session;
  const catchUpData = data.catch_up;
  const volumeNotes = data.volume_notes || {};

  // Determine hero card state
  let heroState = 'next_up'; // next_up | in_progress | left_open | week_complete
  if (activeSession) {
    heroState = activeSession.stale ? 'left_open' : 'in_progress';
  } else if (data.week_complete) {
    heroState = 'week_complete';
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-5 pt-6 pb-2 flex-shrink-0">
        <p className="text-[13px] font-semibold text-tx-3">{formatTodayLong()}</p>
        <h1 className="text-[26px] font-bold text-tx mt-0.5" style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif", letterSpacing: '-0.02em' }}>
          Train
        </h1>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pt-3 pb-4" style={{ WebkitOverflowScrolling: 'touch' }}>
        <div className="flex flex-col gap-3">
          {/* Hero card — three states */}
          {heroState === 'next_up' && (
            <div className="rounded-[20px] border border-hair p-[18px]" style={{ background: 'var(--accent-surface)' }}>
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-bold text-points">Next up</span>
                <span className="text-[12.5px] font-semibold text-tx-3">~{data.duration_estimate || '?'} min</span>
              </div>
              <div className="text-[22px] font-bold mt-2" style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif", letterSpacing: '-0.01em' }}>
                {next_workout.label}
              </div>
              <div className="text-[14px] font-medium text-tx-2 mt-0.5">
                {next_workout.subtitle}
              </div>

              <div className={data.is_gap_day ? "flex flex-col gap-1.5 mt-3" : "flex flex-wrap gap-1.5 mt-3"}>
                {next_workout.exercises.map((ex, i) => {
                  const gapReason = data.gap_reasons?.[ex.name];
                  if (data.is_gap_day && gapReason) {
                    return (
                      <div key={i} className="flex items-baseline gap-2">
                        <span
                          className="text-[12.5px] font-semibold text-tx-2 rounded-full px-2.5 py-1"
                          style={{ background: 'color-mix(in oklab, var(--points) 15%, transparent)' }}
                        >
                          {ex.name}
                        </span>
                        <span className="text-[11.5px] font-medium text-tx-3">{gapReason}</span>
                      </div>
                    );
                  }
                  // The bonus slot is optional by design — it holds only work
                  // that costs little if skipped. Showing it dashed and labelled
                  // means the card answers "is there a fifth exercise?" without
                  // having to start the session to find out.
                  return (
                    <span
                      key={i}
                      className="text-[12.5px] font-semibold rounded-full px-2.5 py-1"
                      style={{
                        background: ex.is_catchup
                          ? 'color-mix(in oklab, var(--points) 20%, transparent)'
                          : ex.is_bonus ? 'transparent' : 'var(--card-2)',
                        border: ex.is_bonus ? '1px dashed var(--hairline)' : undefined,
                        color: ex.is_catchup ? 'var(--points)' : ex.is_bonus ? 'var(--text-3)' : 'var(--text-2)',
                      }}
                    >
                      {ex.name}{ex.is_catchup ? ' ↺' : ''}
                      {ex.is_bonus && <span className="ml-1.5 text-[10.5px] font-medium opacity-70">bonus</span>}
                    </span>
                  );
                })}
              </div>
              <button
                onClick={handleStartWorkout}
                className="w-full mt-4 h-[54px] rounded-[14px] text-[16.5px] font-bold press-scale"
                style={{ background: 'var(--points)', color: 'var(--accent-surface)' }}
              >
                Start workout
              </button>
            </div>
          )}

          {heroState === 'in_progress' && (
            <div className="rounded-[20px] border border-hair p-[18px]" style={{ background: 'var(--accent-surface)' }}>
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-bold text-points">In progress</span>
                <span className="text-[12.5px] font-semibold font-num text-tx-3">
                  {Math.floor(activeSession.elapsed_hours * 60)} min · {activeSession.sets_completed} sets
                </span>
              </div>
              <div className="text-[22px] font-bold mt-2" style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif", letterSpacing: '-0.01em' }}>
                {formatWorkoutType(activeSession.workout_type)}
              </div>
              <button
                onClick={handleResumeWorkout}
                className="w-full mt-4 h-[54px] rounded-[14px] text-[16.5px] font-bold press-scale"
                style={{ background: 'var(--points)', color: 'var(--accent-surface)' }}
              >
                Resume
              </button>
            </div>
          )}

          {heroState === 'left_open' && (
            <div className="rounded-[20px] border border-hair p-[18px]" style={{ background: 'var(--accent-surface)' }}>
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-bold text-cal">Left open</span>
              </div>
              <div className="text-[22px] font-bold mt-2" style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif", letterSpacing: '-0.01em' }}>
                {formatWorkoutType(activeSession.workout_type)}
              </div>
              <p className="text-[13px] text-tx-3 mt-1">
                Started {new Date(activeSession.started_at + 'Z').toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })} · {activeSession.sets_completed} sets logged
              </p>
              <div className="flex gap-3 mt-4">
                <button
                  onClick={handleFinishStale}
                  className="flex-1 h-[48px] rounded-[14px] text-[15px] font-bold press-scale"
                  style={{ background: 'var(--points)', color: 'var(--accent-surface)' }}
                >
                  Finish with what you logged
                </button>
                <button
                  onClick={handleDiscardStale}
                  className="h-[48px] px-5 rounded-[14px] border border-hair text-[15px] font-bold text-tx-3 press-scale"
                >
                  Discard
                </button>
              </div>
            </div>
          )}

          {heroState === 'week_complete' && (
            <div className="rounded-[20px] border border-hair p-[18px]" style={{ background: 'var(--accent-surface)' }}>
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-bold text-points">Week complete</span>
                <span className="text-[12.5px] font-semibold text-tx-3">{gymCount} of 4 sessions</span>
              </div>
              <div className="text-[22px] font-bold mt-2" style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif", letterSpacing: '-0.01em' }}>
                You're done for the week
              </div>
              <p className="text-[14px] text-tx-2 mt-1 leading-[1.5]">
                Next up: {next_workout.label}, from Monday.
              </p>
              <button
                onClick={() => setShowTrainAnywayConfirm(true)}
                className="mt-3 text-[13px] font-semibold text-tx-3 press-scale"
              >
                Train anyway
              </button>
            </div>
          )}

          {/* Train anyway confirmation */}
          {showTrainAnywayConfirm && (
            <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.5)' }}>
              <div className="bg-card rounded-[20px] p-6 mx-8 max-w-sm w-full">
                <h3 className="text-[17px] font-bold text-tx">Train anyway?</h3>
                <p className="text-[14px] text-tx-2 mt-2 leading-[1.5]">
                  You've hit 4 sessions this week — recovery is when the adaptation happens.
                </p>
                <div className="flex gap-3 mt-5">
                  <button
                    onClick={() => setShowTrainAnywayConfirm(false)}
                    className="flex-1 h-[48px] rounded-[13px] border border-hair text-[15px] font-bold text-tx-2 press-scale"
                  >
                    Rest up
                  </button>
                  <button
                    onClick={() => { setShowTrainAnywayConfirm(false); handleStartWorkout(); }}
                    className="flex-1 h-[48px] rounded-[13px] text-[15px] font-bold press-scale"
                    style={{ background: 'var(--points)', color: 'var(--accent-surface)' }}
                  >
                    Start workout
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* First-run equipment prompt */}
          {!data.gym_equipment_set && (
            <div className="rounded-[20px] border border-hair p-[18px]" style={{ background: 'var(--card)' }}>
              <div className="text-[15px] font-bold text-tx">What equipment does your gym have?</div>
              <p className="text-[13px] text-tx-2 mt-1.5 leading-[1.5]">
                We'll only programme exercises you can actually do. Takes 30 seconds.
              </p>
              <div className="flex gap-2 mt-3.5">
                <button
                  onClick={() => navigate('/settings#equipment')}
                  className="flex-1 h-[44px] rounded-[12px] text-[14px] font-bold press-scale flex items-center justify-center"
                  style={{ background: 'var(--points)', color: 'var(--accent-surface)' }}
                >
                  Set up equipment
                </button>
                <button
                  onClick={handleSkipEquipment}
                  className="h-[44px] px-5 rounded-[12px] border border-hair text-[14px] font-bold text-tx-3 press-scale"
                >
                  Skip
                </button>
              </div>
            </div>
          )}

          {/* Variation refresh prompt */}
          {data.variation_refresh?.prompt && (
            <div className="rounded-[20px] border border-points/30 p-[18px] tint-points">
              <p className="text-[14px] font-bold text-tx">Seven weeks on these lifts — refresh with variations?</p>
              <p className="text-[13px] text-tx-2 mt-1">Progression continues on the new lifts; your history stays.</p>
              <div className="flex gap-2 mt-3">
                <button
                  onClick={async () => { await api.acceptRefresh(); load(); }}
                  className="flex-1 h-[44px] rounded-[12px] text-[14px] font-bold press-scale"
                  style={{ background: 'var(--points)', color: 'white' }}
                >
                  Refresh
                </button>
                <button
                  onClick={async () => { await api.snoozeRefresh(); load(); }}
                  className="flex-1 h-[44px] rounded-[12px] text-[14px] font-bold text-tx-3 border border-hair press-scale"
                >
                  Not yet
                </button>
              </div>
            </div>
          )}

          {/* Smith bar weight prompt */}
          {data.smith_bar_weight_needed && (
            <SmithBarWeightPrompt onDone={load} />
          )}

          {/* Load entry confirmation */}
          {data.load_entry_confirmation_needed && !data.smith_bar_weight_needed && (
            <div className="rounded-[20px] border border-hair p-[18px]" style={{ background: 'var(--card)' }}>
              <div className="text-[15px] font-bold text-tx">Confirm how you log weight</div>
              <p className="text-[13px] text-tx-2 mt-1.5 leading-[1.5]">
                Smith Machine exercises are logged as per-side weight (bar not counted). All other exercises are logged as total weight.
              </p>
              <button
                onClick={async () => { await api.confirmLoadEntry(); load(); }}
                className="w-full mt-3 h-[44px] rounded-[12px] text-[14px] font-bold press-scale"
                style={{ background: 'var(--points)', color: 'var(--accent-surface)' }}
              >
                Confirm
              </button>
            </div>
          )}

          {/* Knee block prompt (21 days) */}
          {data.knee_block_prompt && (
            <div className="rounded-[20px] border border-hair p-[18px]" style={{ background: 'var(--card)' }}>
              <div className="text-[15px] font-bold text-tx">{data.knee_block_prompt.message}</div>
              <p className="text-[13px] text-tx-2 mt-1.5 leading-[1.5]">
                {data.knee_block_prompt.physio_note}
              </p>
              <div className="flex gap-2 mt-3">
                <button
                  onClick={async () => { await api.snoozeKneeBlock(); load(); }}
                  className="flex-1 h-[44px] rounded-[12px] text-[14px] font-bold text-tx-3 border border-hair press-scale"
                >
                  Continue
                </button>
                <button
                  onClick={async () => { await api.setKneeBlock(false); load(); }}
                  className="flex-1 h-[44px] rounded-[12px] text-[14px] font-bold press-scale"
                  style={{ background: 'var(--points)', color: 'white' }}
                >
                  Exit knee block
                </button>
                <button
                  onClick={async () => { await api.snoozeKneeBlock(); load(); }}
                  className="h-[44px] px-4 rounded-[12px] text-[14px] font-bold text-tx-3 border border-hair press-scale"
                >
                  Snooze
                </button>
              </div>
            </div>
          )}

          {/* Log other activity */}
          <button
            onClick={() => setActivitySheetOpen(true)}
            className="flex items-center gap-3 text-left bg-card rounded-[20px] border border-hair p-3.5 px-4 press-scale"
          >
            <span className="w-10 h-10 rounded-[12px] bg-card-2 flex items-center justify-center text-[19px] text-drinks flex-shrink-0">+</span>
            <span className="flex-1 min-w-0">
              <span className="block text-[15px] font-bold text-tx">Log other activity</span>
              <span className="block text-[13px] font-semibold text-tx-3 mt-0.5">Swim, run, cycle, hike — just type and time</span>
            </span>
            <span className="text-tx-3 text-[17px] flex-shrink-0">›</span>
          </button>

          {/* This week strip */}
          <div className="bg-card rounded-[20px] border border-hair p-[18px]">
            <div className="flex items-baseline justify-between">
              <span className="text-[15px] font-bold text-tx">This week</span>
              <span className="text-[12.5px] font-semibold text-tx-3">{gymCount} gym · {swimCount} swim</span>
            </div>
            <div className="grid grid-cols-7 gap-1.5 mt-3.5">
              {weekStrip.map((d) => {
                const isToday = d.date === todayStr();
                let bg = 'transparent';
                let border = `1px solid var(--hair)`;
                let fg = 'var(--text-3)';
                let mark = '';
                if (d.gym) {
                  bg = 'color-mix(in oklab, var(--points) 18%, transparent)';
                  border = '1px solid color-mix(in oklab, var(--points) 30%, transparent)';
                  fg = 'var(--points)';
                  mark = '✓';
                } else if (d.swim) {
                  bg = 'color-mix(in oklab, var(--drinks) 18%, transparent)';
                  border = '1px solid color-mix(in oklab, var(--drinks) 30%, transparent)';
                  fg = 'var(--drinks)';
                  mark = '~';
                } else if (isToday) {
                  border = '2px solid var(--points)';
                }
                return (
                  <div key={d.date} className="flex flex-col items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-tx-3">{d.label}</span>
                    <div
                      className="w-[38px] h-[44px] rounded-[12px] flex items-center justify-center text-[14px] font-bold font-num"
                      style={{ background: bg, border, color: fg }}
                    >
                      {mark}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex gap-3.5 mt-3">
              <span className="flex items-center gap-1.5 text-[12px] font-semibold text-tx-3">
                <span className="w-2 h-2 rounded-full bg-points" /> Gym
              </span>
              <span className="flex items-center gap-1.5 text-[12px] font-semibold text-tx-3">
                <span className="w-2 h-2 rounded-full bg-drinks" /> Swim
              </span>
            </div>

            {/* Rotation progress */}
            {data.rotation_progress && (
              <div className="mt-4 pt-3.5" style={{ borderTop: '1px solid var(--hair)' }}>
                <span className="text-[13px] font-bold text-tx-2">Rotation</span>
                <div className="flex gap-2 mt-2">
                  {data.rotation_progress.map(slot => (
                    <div key={slot.type} className="flex items-center gap-1.5">
                      <span
                        className="w-[10px] h-[10px] rounded-full"
                        style={{
                          background: slot.done ? 'var(--points)' : 'transparent',
                          border: slot.done ? 'none' : '2px solid var(--text-3)',
                        }}
                      />
                      <span className={`text-[12.5px] font-semibold ${slot.done ? 'text-tx' : 'text-tx-3'}`}>
                        {slot.label}
                      </span>
                    </div>
                  ))}
                </div>
                {data.rotation_progress.filter(s => s.warning).map(s => (
                  <div key={s.type} className="text-[12.5px] font-medium text-tx-3 mt-2">
                    {s.warning}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Stalled lifts */}
          {data.stalled_lifts && data.stalled_lifts.length > 0 && (
            <div className="bg-card rounded-[20px] border border-hair p-[18px]">
              <span className="text-[15px] font-bold text-tx">Stalled lifts</span>
              <div className="flex flex-col gap-1.5 mt-2.5">
                {data.stalled_lifts.map(sl => (
                  <div key={sl.exercise_id} className="flex items-center justify-between">
                    <span className="text-[13.5px] font-semibold text-tx-2">{sl.name}</span>
                    <span className="text-[12.5px] font-num text-cal">
                      {sl.load_type === 'assistance' ? `${sl.weight_kg} kg assist` : `${sl.weight_kg} kg`} · {sl.sessions} sessions
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Weekly volume + conditioning */}
          <WeeklyVolumeCard volume={volume} volumeNotes={volumeNotes} />

        </div>
      </div>

      {/* Sheets */}
      {detailExercise && <ExerciseDetailSheet exerciseId={detailExercise.id || detailExercise} exerciseName={detailExercise.name} onClose={() => setDetailExercise(null)} />}
      {activitySheetOpen && <LogActivitySheet onClose={() => { setActivitySheetOpen(false); load(); }} />}
    </div>
  );
}

// ─── Exercise Card (reusable for template + catch-up) ───────
// ─── Collapsed exercise row (non-active slot) ──────────────
function CollapsedExercise({ ex, allDone, onTap, onSwap, onRemove }) {
  // An exercise the templates name but the exercises table doesn't have cannot
  // be selected or swapped, because every one of those paths is keyed on its
  // id. Say so on the card rather than looking broken when tapped.
  const unavailable = !ex.exercise_id;
  return (
    <div
      className="bg-card rounded-[20px] border border-hair w-full press-scale"
      style={{ opacity: unavailable ? 0.45 : allDone ? 0.6 : 0.75 }}
    >
      <button onClick={unavailable ? undefined : onTap} disabled={unavailable} className="w-full text-left p-4 pb-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            {allDone && <span className="text-points text-[14px]">✓</span>}
            <span className={`text-[15px] font-semibold truncate ${allDone ? 'text-tx-2 line-through' : 'text-tx'}`}>
              {ex.name}
            </span>
            {ex.is_bonus && <span className="text-[10.5px] font-medium text-tx-3 opacity-70">bonus</span>}
          </div>
          <span className="text-[13px] text-tx-3 flex-shrink-0 ml-2">{ex.sets}×{ex.reps}</span>
        </div>
        {ex.gap_reason && (
          <div className="text-[11.5px] font-medium text-tx-3 mt-1">{ex.gap_reason}</div>
        )}
        {unavailable && (
          <div className="text-[11.5px] font-medium text-tx-3 mt-1">Not set up in your exercise list — swap it for one that is.</div>
        )}
      </button>
      {/* Swap lives here too, not only on the open card: a slot you cannot make
          active was previously a slot you could not change either. */}
      <div className="flex gap-4 px-4 pb-3">
        {onSwap && (
          <button
            onClick={(e) => { e.stopPropagation(); onSwap(ex); }}
            className="text-[12.5px] font-semibold text-tx-3 press-scale"
          >
            Swap
          </button>
        )}
        {onRemove && (
          <button
            onClick={(e) => { e.stopPropagation(); onRemove(ex); }}
            className="text-[12.5px] font-semibold text-tx-3 press-scale"
          >
            Remove
          </button>
        )}
      </div>
    </div>
  );
}

function ExerciseCard({ ex, sets, last, onSetChange, onCompleteSet, onAddSet, onDeleteSet, onDetail, onProg, onSwap, loadSuggestion }) {
  const exId = ex.exercise_id;
  const isAssist = ex.load_type === 'assistance';
  const isPerSide = ex.load_entry === 'per_side';
  const allDone = sets.length > 0 && sets.every(s => s.done);
  const lastTxt = last.length > 0
    ? last.map(l => isAssist && l.effective_load_kg != null
        ? `${l.weight_kg}→${l.effective_load_kg}×${l.reps}`
        : isPerSide
          ? `${l.weight_kg}/s×${l.reps}`
          : `${l.weight_kg}×${l.reps}`
      ).join(', ')
    : '—';

  return (
    <div className="bg-card rounded-[20px] border border-hair p-4" style={allDone ? { borderColor: 'color-mix(in oklab, var(--points) 30%, var(--hair))' } : undefined}>
      {/* Exercise header */}
      <div className="flex items-start gap-2.5">
        <div className="flex-1 min-w-0 cursor-pointer" onClick={() => exId && onDetail({ id: exId, name: ex.name })}>
          <div className="flex items-center gap-2">
            <span className="text-[16.5px] font-bold text-tx truncate">{ex.name}</span>
            <span className="text-tx-3 text-[13px] flex-shrink-0">›</span>
          </div>
          <div className="text-[13px] font-semibold text-tx-3 mt-0.5">
            {ex.sets}×{ex.reps} · last: {lastTxt}
          </div>
        </div>
        <button onClick={() => exId && onProg(exId)} title="Progression" className="w-[38px] h-[38px] rounded-[11px] border border-hair bg-card-2 text-tx-2 text-[14px] press-scale flex-shrink-0 flex items-center justify-center">
          ▁▄▆
        </button>
        <button onClick={() => onSwap(ex)} title="Swap" className="w-[38px] h-[38px] rounded-[11px] border border-hair bg-card-2 text-tx-2 text-[15px] press-scale flex-shrink-0 flex items-center justify-center">
          ⇄
        </button>
      </div>

      {/* Gap reason (Upper C gap day) */}
      {ex.gap_reason && (
        <div className="mt-1.5 px-3 py-1.5 rounded-[10px] text-[12px] font-medium text-tx-3" style={{ background: 'color-mix(in oklab, var(--points) 8%, var(--card-2))' }}>
          {ex.gap_reason}
        </div>
      )}

      {/* Load suggestion */}
      {loadSuggestion && (
        <div className="mt-2 px-3 py-2 rounded-[10px] text-[12.5px] text-tx-2" style={{ background: loadSuggestion.type === 'increase' ? 'color-mix(in oklab, var(--points) 10%, var(--card-2))' : 'color-mix(in oklab, var(--cal) 10%, var(--card-2))' }}>
          {loadSuggestion.message}
        </div>
      )}

      {/* Set header row */}
      <div className="grid gap-2 items-center mt-3.5 px-0.5" style={{ gridTemplateColumns: '22px 54px 1fr 1fr 42px 24px' }}>
        <span className="text-[11px] font-bold text-tx-3">set</span>
        <span className="text-[11px] font-bold text-tx-3">prev</span>
        <span className="text-[11px] font-bold text-tx-3 text-center">{isAssist ? 'assist' : isPerSide ? '/side' : 'kg'}</span>
        <span className="text-[11px] font-bold text-tx-3 text-center">reps</span>
        <span className="text-[11px] font-bold text-tx-3 text-center">✓</span>
        <span />
      </div>

      {/* Set rows */}
      <div className="flex flex-col gap-2 mt-1.5">
        {sets.map((set) => {
          const prev = last.find(l => l.set_number === set.set_number);
          const prevTxt = prev ? (isPerSide ? `${prev.weight_kg}/s×${prev.reps}` : `${prev.weight_kg}×${prev.reps}`) : '—';
          return (
            <div key={`${exId}-${set.set_number}`} className="grid gap-2 items-center" style={{ gridTemplateColumns: '22px 54px 1fr 1fr 42px 24px' }}>
              <span className="text-[14px] font-semibold font-num text-tx-3">{set.set_number}</span>
              <span className="text-[13px] font-medium font-num text-tx-3 truncate">{prevTxt}</span>
              <input
                type="number"
                inputMode="decimal"
                step="0.5"
                value={set.weight_kg}
                onChange={e => onSetChange(exId, set.set_number, 'weight_kg', e.target.value)}
                placeholder={prev?.weight_kg != null ? String(prev.weight_kg) : '—'}
                className="h-[52px] w-full rounded-[13px] border border-hair text-[18px] font-semibold text-center text-tx font-num min-w-0"
                style={{ background: set.done ? 'color-mix(in oklab, var(--points) 8%, var(--card-2))' : 'var(--card-2)' }}
              />
              <input
                type="number"
                inputMode="numeric"
                step="1"
                value={set.reps}
                onChange={e => onSetChange(exId, set.set_number, 'reps', e.target.value)}
                placeholder={prev?.reps != null ? String(prev.reps) : '—'}
                className="h-[52px] w-full rounded-[13px] border border-hair text-[18px] font-semibold text-center text-tx font-num min-w-0"
                style={{ background: set.done ? 'color-mix(in oklab, var(--points) 8%, var(--card-2))' : 'var(--card-2)' }}
              />
              <button
                onClick={() => onCompleteSet(exId, set.set_number, ex.name, ex.slot)}
                className={`h-[52px] rounded-[13px] text-[18px] press-scale flex items-center justify-center${set.done && !set.synced ? ' animate-pulse' : ''}`}
                style={{
                  background: set.done
                    ? (set.synced ? 'var(--points)' : 'color-mix(in oklab, var(--points) 60%, var(--card-2))')
                    : 'transparent',
                  border: set.done ? '1px solid var(--points)' : '1px solid var(--hair)',
                  color: set.done ? 'var(--accent-surface)' : 'var(--text-3)',
                }}
              >
                {set.done && !set.synced ? '↻' : '✓'}
              </button>
              <button
                onClick={() => onDeleteSet(exId, set.set_number)}
                className="h-[52px] text-[17px] text-tx-3 press-scale flex items-center justify-center"
                style={{ opacity: sets.length <= 1 ? 0.3 : 1 }}
                disabled={sets.length <= 1}
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>

      {/* Per-side effective total */}
      {isPerSide && sets.length > 0 && sets[0].weight_kg && (
        <div className="mt-1.5 text-[12px] font-semibold text-tx-3 text-center">
          {sets[0].weight_kg}/side · {Math.round((parseFloat(sets[0].weight_kg) * 2 + (ex.bar_weight_kg || 0)) * 10) / 10} kg total
        </div>
      )}

      {/* Add set */}
      <button
        onClick={() => onAddSet(exId)}
        className="mt-2.5 h-[44px] w-full rounded-[12px] border border-dashed border-hair text-[14px] font-bold text-tx-2 press-scale"
      >
        + add set
      </button>
    </div>
  );
}

// ─── Cardio Add Sheet ───────────────────────────────────────
function CardioAddSheet({ onAdd, onClose, defaultMinutes }) {
  const [type, setType] = useState('');
  const [duration, setDuration] = useState(defaultMinutes ? String(defaultMinutes) : '');

  return (
    <Sheet open={true} onClose={onClose} title="Add cardio">
      <div className="px-5 pb-6 space-y-4">
        <div>
          <p className="text-[12.5px] font-bold text-tx-3 mb-2">Machine</p>
          <div className="flex flex-wrap gap-2">
            {GYM_CARDIO_TYPES.map(ct => (
              <button
                key={ct.id}
                onClick={() => setType(ct.id)}
                className="px-4 py-2.5 rounded-[13px] text-[14px] font-semibold press-scale"
                style={{
                  background: type === ct.id ? 'color-mix(in oklab, var(--points) 14%, transparent)' : 'transparent',
                  border: type === ct.id ? '2px solid var(--points)' : '1px solid var(--hair)',
                  color: 'var(--text)',
                }}
              >
                {ct.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="text-[12.5px] font-bold text-tx-3 mb-2">Duration</p>
          <div className="flex gap-2">
            {[10, 15, 20, 30].map(d => (
              <button
                key={d}
                onClick={() => setDuration(String(d))}
                className="flex-1 h-[48px] rounded-[12px] text-[15px] font-semibold font-num press-scale"
                style={{
                  background: duration === String(d) ? 'color-mix(in oklab, var(--points) 14%, transparent)' : 'transparent',
                  border: duration === String(d) ? '2px solid var(--points)' : '1px solid var(--hair)',
                  color: 'var(--text)',
                }}
              >
                {d}
              </button>
            ))}
          </div>
          <input
            type="number"
            inputMode="numeric"
            value={!['10','15','20','30'].includes(duration) ? duration : ''}
            onChange={e => setDuration(e.target.value)}
            placeholder="Custom minutes"
            className="mt-2 w-full px-3 py-2.5 rounded-[13px] border border-hair text-[14px] text-tx bg-card-2"
          />
        </div>
        {/* The button is disabled until a machine is chosen. With nothing
            saying so, it reads as a broken button — which is exactly how it
            was reported. Name what is missing instead. */}
        {(!type || !duration) && (
          <p className="text-[12.5px] font-semibold text-tx-3 text-center">
            {!type && !duration ? 'Pick a machine and a duration' : !type ? 'Pick a machine first' : 'Set a duration'}
          </p>
        )}
        <button
          onClick={() => type && duration && onAdd(type, parseInt(duration))}
          disabled={!type || !duration}
          className="w-full h-[54px] rounded-[14px] text-[16px] font-bold press-scale disabled:opacity-40"
          style={{ background: 'var(--points)', color: 'var(--accent-surface)' }}
        >
          Add
        </button>
      </div>
    </Sheet>
  );
}

// ─── Smith Bar Weight Prompt ─────────────────────────────────
function SmithBarWeightPrompt({ onDone }) {
  const [weight, setWeight] = useState('7');
  const [saving, setSaving] = useState(false);

  async function handleSubmit() {
    const kg = parseFloat(weight);
    if (!kg || kg < 0) return;
    setSaving(true);
    try {
      await api.setSmithBarWeight(kg);
      onDone();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-[20px] border border-hair p-[18px]" style={{ background: 'var(--card)' }}>
      <div className="text-[15px] font-bold text-tx">How heavy is your gym's Smith Machine bar?</div>
      <p className="text-[13px] text-tx-2 mt-1.5 leading-[1.5]">
        Smith machines have different bar weights (typically 7-15 kg). This is added to your per-side entries for accurate tracking.
      </p>
      <div className="flex items-center gap-3 mt-3">
        <input
          type="number"
          value={weight}
          onChange={e => setWeight(e.target.value)}
          step="0.5"
          min="0"
          className="w-20 px-3 py-2 rounded-[10px] border border-hair text-[15px] font-num text-tx text-center bg-card-2"
        />
        <span className="text-[14px] text-tx-2">kg</span>
        <button
          onClick={handleSubmit}
          disabled={saving}
          className="ml-auto h-[40px] px-5 rounded-[12px] text-[14px] font-bold press-scale disabled:opacity-40"
          style={{ background: 'var(--points)', color: 'var(--accent-surface)' }}
        >
          {saving ? 'Saving...' : 'Save'}
        </button>
      </div>
    </div>
  );
}

// ─── Weekly Volume Card ──────────────────────────────────────
function WeeklyVolumeCard({ volume, volumeNotes }) {
  if (!volume) return null;

  const muscleVolume = volume.muscle_volume || [];
  const conditioning = volume.conditioning || [];
  const maxTarget = Math.max(1, ...muscleVolume.map(m => m.target[1] || 12));

  const MUSCLE_LABELS = {
    chest: 'Chest', back: 'Back', shoulders: 'Shoulders', triceps: 'Triceps',
    biceps: 'Biceps', quads: 'Quads', hamstrings: 'Hamstrings', calves: 'Calves', abs: 'Abs',
    lower_back: 'Lower back',
  };

  const unmapped = volume.unmapped_exercises;

  return (
    <div className="bg-card rounded-[20px] border border-hair p-[18px]">
      <div className="flex items-baseline justify-between">
        <span className="text-[15px] font-bold text-tx">Sets this week</span>
        <span className="text-[12.5px] font-semibold text-tx-3">rolling 7 days</span>
      </div>
      {muscleVolume.length > 0 ? (
        <div className="flex flex-col gap-2 mt-3.5">
          {muscleVolume.map(m => {
            const [lo, hi] = m.target;
            // Knee block note: use muted color instead of warning for expected low volume
            const barColor = m.knee_block_note
              ? 'var(--text-3)'
              : m.sets < lo ? 'var(--cal)' : m.sets <= hi ? 'var(--points)' : 'var(--text-3)';
            const barWidth = `${Math.min(100, Math.round((m.sets / maxTarget) * 100))}%`;
            return (
              <div key={m.muscle}>
                <div className="grid items-center gap-2" style={{ gridTemplateColumns: '72px 1fr 28px 38px' }}>
                  <span className="text-[13px] font-semibold text-tx-2 capitalize">{MUSCLE_LABELS[m.muscle] || m.muscle}</span>
                  <div className="h-[7px] rounded-full overflow-hidden bg-card-2 relative">
                    <div className="h-full rounded-full" style={{ width: barWidth, background: barColor, transition: 'width .3s' }} />
                  </div>
                  <span className="text-[13px] font-bold font-num text-right" style={{ color: barColor }}>{m.sets}</span>
                  <span className="text-[11px] font-num text-tx-3 text-right">avg {m.avg4w}</span>
                </div>
                {m.knee_block_note && (
                  <div className="text-[10.5px] text-tx-3 ml-[80px] mt-0.5">{m.knee_block_note}</div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-[13px] text-tx-3 mt-3">Complete a gym session to see volume data</p>
      )}

      {/* Unmapped exercises */}
      {unmapped && Object.keys(unmapped).length > 0 && (
        <div className="mt-2 px-1">
          <span className="text-[11px] font-bold text-cal uppercase tracking-wider">Unmapped</span>
          {Object.entries(unmapped).map(([name, sets]) => (
            <div key={name} className="text-[12px] text-tx-3 mt-0.5">{name} — {sets} sets</div>
          ))}
        </div>
      )}

      {/* Conditioning section */}
      {conditioning.length > 0 && (
        <>
          <div className="flex items-baseline justify-between mt-4 pt-4 border-t border-hair">
            <span className="text-[15px] font-bold text-tx">Conditioning</span>
            <span className="text-[13px] font-semibold font-num text-drinks">{conditioning.length} this week</span>
          </div>
          <div className="flex flex-col gap-2.5 mt-3">
            {conditioning.map((a, i) => (
              <div key={i} className="grid items-center gap-2.5" style={{ gridTemplateColumns: '20px 1fr 44px 58px' }}>
                <span className="w-[10px] h-[10px] rounded-full" style={{ background: a.type.toLowerCase() === 'swimming' ? 'var(--drinks)' : 'var(--cal)' }} />
                <span className="text-[13.5px] font-semibold text-tx-2 capitalize">{a.type}{a.in_session ? ' (gym)' : ''}</span>
                <span className="text-[12.5px] font-semibold text-tx-3">{formatDate(a.date)}</span>
                <span className="text-[13.5px] font-semibold font-num text-right">{a.duration_min} min</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ─── Session Complete Screen ─────────────────────────────────
function CompleteScreen({ data: cd, allData, onBack }) {
  const nextWorkoutLabel = cd.nextType
    ? formatWorkoutType(cd.nextType)
    : 'Next session';

  return (
    <div className="flex flex-col h-full px-5">
      <div className="flex-1 flex flex-col justify-center items-center text-center">
        <div
          className="w-[76px] h-[76px] rounded-full flex items-center justify-center text-[34px]"
          style={{ background: 'var(--points)', color: 'var(--accent-surface)', animation: 'popin .3s ease-out' }}
        >
          ✓
        </div>
        <div className="text-[26px] font-bold mt-[18px]" style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif" }}>
          Session logged
        </div>
        <div className="text-[15px] font-semibold text-tx-2 mt-1">
          {cd.workout.label} · that's {cd.gymThisWeek} this week
        </div>
        <div
          className="mt-2.5 text-[14px] font-bold text-points rounded-full px-4 py-1.5"
          style={{ background: 'var(--card)', border: '1px solid var(--hair)' }}
        >
          +{cd.duration >= 60 ? 30 : cd.duration >= 45 ? 25 : cd.duration >= 30 ? 20 : 12} points earned
        </div>

        {/* Stats grid */}
        <div className="grid grid-cols-3 gap-2.5 w-full mt-6">
          {[
            { val: `${cd.duration}m`, label: 'duration' },
            { val: cd.totalVolume > 1000 ? `${Math.round(cd.totalVolume / 100) / 10}t` : `${cd.totalVolume}`, label: 'volume (kg)' },
            { val: String(cd.totalSets), label: 'sets done' },
          ].map(s => (
            <div key={s.label} className="bg-card rounded-[16px] border border-hair p-3.5">
              <div className="text-[21px] font-bold font-num">{s.val}</div>
              <div className="text-[12px] font-semibold text-tx-3 mt-0.5">{s.label}</div>
            </div>
          ))}
        </div>

        {/* Honest completion note */}
        {cd.corePlanned != null && cd.coreCompleted != null && (
          <div className="w-full mt-3 bg-card rounded-[16px] border border-hair p-3.5 text-left">
            <div className="text-[14px] text-tx-2">
              {cd.coreCompleted} of {cd.corePlanned} main lifts done{cd.swapCount > 0 ? ` — you swapped ${cd.swapCount}` : ''}.
              {cd.missedExercises?.length > 0 && cd.coreCompleted < cd.corePlanned && (
                <span> {cd.missedExercises.join(', ')} didn't happen — {cd.missedExercises.length === 1 ? "it'll" : "they'll"} be first next {formatWorkoutType(cd.workout.type)}.</span>
              )}
            </div>
          </div>
        )}

        {/* Cardio summary */}
        {cd.cardio?.length > 0 && (
          <div className="w-full mt-3 bg-card rounded-[16px] border border-hair p-3.5 text-left">
            <div className="text-[12px] font-bold text-tx-3 mb-1">Cardio</div>
            {cd.cardio.map((c, i) => (
              <div key={i} className="text-[13px] text-tx-2">{c.type} · {c.duration_min} min</div>
            ))}
          </div>
        )}

        {/* Up next card */}
        <div className="w-full mt-3.5 bg-card rounded-[18px] border border-hair p-4 text-left flex items-center gap-3">
          <div className="flex-1">
            <div className="text-[12.5px] font-bold text-points">Up next in your queue</div>
            <div className="text-[17px] font-bold mt-1 font-num">{nextWorkoutLabel}</div>
          </div>
          <span className="text-tx-3 text-[18px]">›</span>
        </div>
      </div>

      <button
        onClick={onBack}
        className="h-[54px] rounded-[14px] bg-card-2 text-[16px] font-bold text-tx press-scale mb-7"
      >
        Back to Train
      </button>
    </div>
  );
}

// ─── Exercise Detail Sheet (offline-capable) ─────────────────
function ExerciseDetailSheet({ exerciseId, exerciseName, onClose }) {
  const [ex, setEx] = useState(null);

  useEffect(() => {
    api.getExercise(exerciseId).then(setEx).catch(() => {
      if (exerciseName) {
        const lib = getExerciseLib();
        const found = lib[exerciseName];
        if (found) setEx(found);
      }
    });
  }, [exerciseId, exerciseName]);

  if (!ex) return null;

  const youtubeUrl = ex.youtube_search_term
    ? `https://www.youtube.com/results?search_query=${encodeURIComponent(ex.youtube_search_term)}`
    : null;

  return (
    <Sheet open={true} onClose={onClose} title={ex.name} height="tall">
      <div className="px-5 pb-6 space-y-5">
        <MuscleHighlight primaryMuscles={ex.primary_muscles} secondaryMuscles={ex.secondary_muscles} />

        <div className="flex flex-wrap gap-1.5">
          {ex.primary_muscles.map(m => (
            <span key={m} className="text-[12px] font-semibold px-2.5 py-1 rounded-full" style={{ background: 'color-mix(in oklab, var(--protein) 15%, transparent)', color: 'var(--protein)' }}>
              {m.replace(/_/g, ' ')}
            </span>
          ))}
          {ex.secondary_muscles.map(m => (
            <span key={m} className="text-[12px] font-semibold px-2.5 py-1 rounded-full" style={{ background: 'color-mix(in oklab, var(--cal) 12%, transparent)', color: 'var(--cal)' }}>
              {m.replace(/_/g, ' ')}
            </span>
          ))}
        </div>

        <div>
          <p className="text-[12.5px] font-bold text-tx-3 mb-2">Form cues</p>
          <ol className="space-y-2">
            {ex.form_cues.map((cue, i) => (
              <li key={i} className="text-[14px] text-tx-2 flex gap-2.5 leading-[1.5]">
                <span className="text-points font-bold flex-shrink-0 w-5 text-right">{i + 1}.</span>
                <span>{cue}</span>
              </li>
            ))}
          </ol>
        </div>

        <div>
          <p className="text-[12.5px] font-bold text-tx-3 mb-2">Common mistakes</p>
          <ul className="space-y-2">
            {ex.common_mistakes.map((m, i) => (
              <li key={i} className="text-[14px] text-tx-2 flex gap-2.5 leading-[1.5]">
                <span className="text-cal font-bold flex-shrink-0">!</span>
                <span>{m}</span>
              </li>
            ))}
          </ul>
        </div>

        {youtubeUrl && (
          <a
            href={youtubeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 px-4 py-3.5 rounded-[14px] border border-hair text-[14px] font-semibold text-tx-2 press-scale"
          >
            <span className="text-[18px]">▶</span>
            Watch form demo
          </a>
        )}
      </div>
    </Sheet>
  );
}

// ─── Progression Sheet ───────────────────────────────────────
function ProgressionSheet({ exerciseId, onClose }) {
  const [ex, setEx] = useState(null);
  const [history, setHistory] = useState(null);

  useEffect(() => {
    Promise.all([
      api.getExercise(exerciseId),
      api.getExerciseHistory(exerciseId),
    ]).then(([e, h]) => { setEx(e); setHistory(h); }).catch(() => {});
  }, [exerciseId]);

  if (!ex || !history) return null;

  const h = history.history || [];
  const topSet = h.length > 0 ? h[h.length - 1] : null;
  const twelveWeeksAgo = h.length > 0 ? h[0] : null;
  const delta = topSet && twelveWeeksAgo && h.length >= 2
    ? Math.round((topSet.top_weight - twelveWeeksAgo.top_weight) * 10) / 10
    : null;

  const tooltipStyle = {
    background: 'var(--card)',
    border: '1px solid var(--hair)',
    borderRadius: 12,
    fontSize: 12,
    color: 'var(--text-2)',
  };

  return (
    <Sheet open={true} onClose={onClose} title={ex.name} height="tall">
      <div className="px-5 pb-6 space-y-4">
        <div className="text-[14px] font-semibold text-tx-3">Top set weight · last {h.length} sessions</div>

        <div className="flex gap-3">
          <div className="flex-1 bg-card rounded-[16px] border border-hair p-3.5">
            <div className="text-[12px] font-bold text-tx-3">Current top set</div>
            <div className="text-[22px] font-bold font-num mt-1">
              {topSet ? `${topSet.top_weight}×${topSet.top_reps}` : '—'}
            </div>
          </div>
          <div className="flex-1 bg-card rounded-[16px] border border-hair p-3.5">
            <div className="text-[12px] font-bold text-tx-3">12-week change</div>
            <div className="text-[22px] font-bold font-num text-points mt-1">
              {delta != null ? `${delta > 0 ? '+' : ''}${delta} kg` : '—'}
            </div>
          </div>
        </div>

        {h.length >= 2 && (
          <div className="bg-card rounded-[20px] border border-hair p-[18px]">
            <ResponsiveContainer width="100%" height={170}>
              <LineChart data={h.map(d => ({ date: formatDate(d.date), weight: d.top_weight }))} margin={{ top: 5, right: 5, left: -20, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--hair)" />
                <XAxis dataKey="date" tick={{ fontSize: 10, fill: 'var(--text-3)' }} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: 'var(--text-3)' }} tickLine={false} domain={['auto', 'auto']} />
                <Tooltip contentStyle={tooltipStyle} formatter={v => [`${v} kg`, 'Top set']} />
                <Line type="monotone" dataKey="weight" stroke="var(--points)" strokeWidth={3} dot={{ r: 4, fill: 'var(--points)' }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}

        {history.progression_note && (
          <div className="bg-card rounded-[16px] border border-hair p-3.5 px-4 flex gap-3 items-start">
            <span className="w-[10px] h-[10px] rounded-full bg-points flex-shrink-0 mt-1.5" />
            <div className="text-[14px] font-semibold text-tx-2 leading-[1.5]">{history.progression_note}</div>
          </div>
        )}
      </div>
    </Sheet>
  );
}

// ─── Swap Sheet ──────────────────────────────────────────────
function SwapSheet({ exercise, originalName, onSwap, onClose }) {
  const [subs, setSubs] = useState([]);

  useEffect(() => {
    async function loadSubs() {
      let found = [];
      let allExercises = [];

      // Fetch equipment availability and all exercises in parallel
      let availableEquipment = null;
      try {
        const [equipData, allEx] = await Promise.all([
          api.getEquipment().catch(() => null),
          api.getExercises().catch(() => []),
        ]);
        allExercises = allEx || [];
        if (equipData?.availability) {
          availableEquipment = new Set(
            Object.entries(equipData.availability).filter(([, v]) => v).map(([k]) => k)
          );
        }
      } catch {}

      // 1. Try API by numeric ID
      if (exercise.exercise_id && typeof exercise.exercise_id === 'number') {
        try {
          const ex = await api.getExercise(exercise.exercise_id);
          if (ex?.substitutes?.length) found = ex.substitutes;
        } catch {}
      }

      // 2. Fallback: search all exercises API by name
      if (!found.length) {
        const match = allExercises.find(e => e.name === exercise.name);
        if (match?.substitutes?.length) found = match.substitutes;
      }

      // 3. Fallback: offline library
      if (!found.length) {
        const lib = getExerciseLib();
        const entry = lib[exercise.name];
        if (entry?.substitutes?.length) found = entry.substitutes;
      }

      // Filter by equipment availability
      if (availableEquipment) {
        found = found.filter(subName => {
          // Always allow "swap back to original"
          if (subName === originalName) return true;
          // Check if the substitute's required equipment is available
          const subEx = allExercises.find(e => e.name === subName);
          if (!subEx) return true; // unknown exercise, allow it
          const req = subEx.required_equipment;
          if (!req || req.length === 0) return true;
          const reqArr = typeof req === 'string' ? JSON.parse(req) : req;
          return reqArr.every(key => availableEquipment.has(key));
        });
      }

      // Rank machine/cable options above free-weight (barbell/dumbbell)
      const eqRank = { machine: 0, cable: 1, bodyweight: 2, dumbbell: 3, barbell: 4 };
      found.sort((a, b) => {
        if (a === originalName) return -1;
        if (b === originalName) return 1;
        const exA = allExercises.find(e => e.name === a);
        const exB = allExercises.find(e => e.name === b);
        const rankA = eqRank[exA?.equipment_type] ?? 2;
        const rankB = eqRank[exB?.equipment_type] ?? 2;
        return rankA - rankB;
      });

      // Add "swap back to original" if this is already a swapped exercise
      if (originalName && originalName !== exercise.name) {
        found = found.filter(s => s !== originalName);
        found.unshift(originalName);
      }

      setSubs(found);
    }
    loadSubs();
  }, [exercise.exercise_id, exercise.name, originalName]);

  return (
    <Sheet open={true} onClose={onClose} title={`Swap ${exercise.name}`}>
      <div className="px-5 pb-6 space-y-2">
        <p className="text-[13px] font-semibold text-tx-3 mb-1">Same muscle group alternatives:</p>
        {subs.map((sub, i) => (
          <button
            key={i}
            onClick={() => onSwap(sub)}
            className="w-full text-left px-4 py-3.5 rounded-[14px] border border-hair text-[14px] font-semibold text-tx-2 press-scale hover:border-points transition-colors"
          >
            {sub}{sub === originalName ? ' ↩' : ''}
          </button>
        ))}
        {subs.length === 0 && (
          <p className="text-[13px] text-tx-3 py-4 text-center">No substitutes available for this exercise.</p>
        )}
        <p className="text-[12px] text-tx-3 mt-3">Tap a substitute to swap it in. Prescribed sets carry over.</p>
      </div>
    </Sheet>
  );
}

// ─── Add Exercise Sheet ──────────────────────────────────────
// Searches the full exercise library so anything can be logged, not only what
// today's template happens to prescribe.
function AddExerciseSheet({ onPick, onClose, exclude = [] }) {
  const [all, setAll] = useState([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    api.getExercises()
      .then(list => { if (!cancelled) { setAll(list || []); setLoading(false); } })
      .catch(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  // The API returns primary_muscles as an array; older rows may carry a single
  // primary_muscle string, so accept both.
  const musclesOf = (e) => {
    const m = e.primary_muscles ?? e.primary_muscle;
    if (Array.isArray(m)) return m;
    return m ? [m] : [];
  };

  const inSession = new Set(exclude);
  const q = query.trim().toLowerCase();
  const matches = all
    .filter(e => !inSession.has(e.id))
    .filter(e => !q || e.name.toLowerCase().includes(q)
      || musclesOf(e).some(m => String(m).toLowerCase().includes(q)))
    .slice(0, 40);

  return (
    <Sheet open={true} onClose={onClose} title="Add exercise">
      <div className="px-5 pb-6">
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name or muscle"
          className="w-full px-4 py-3 rounded-[14px] border border-hair bg-card text-[15px] text-tx mb-3"
        />
        {loading && <p className="text-[13px] text-tx-3 py-4 text-center">Loading your exercise list…</p>}
        {!loading && matches.length === 0 && (
          <p className="text-[13px] text-tx-3 py-4 text-center">
            {q ? `Nothing matching "${query}".` : 'Everything is already in this session.'}
          </p>
        )}
        <div className="space-y-2">
          {matches.map(e => (
            <button
              key={e.id}
              onClick={() => onPick(e)}
              className="w-full text-left px-4 py-3.5 rounded-[14px] border border-hair press-scale hover:border-points transition-colors"
            >
              <div className="text-[14px] font-semibold text-tx-2">{e.name}</div>
              {musclesOf(e).length > 0 && (
                <div className="text-[11.5px] text-tx-3 mt-0.5 capitalize">
                  {musclesOf(e).slice(0, 3).map(m => String(m).replace(/_/g, ' ')).join(', ')}
                </div>
              )}
            </button>
          ))}
        </div>
        <p className="text-[12px] text-tx-3 mt-3">Added as 3 sets. It logs exactly like a prescribed lift, and counts as extra rather than as a main lift.</p>
      </div>
    </Sheet>
  );
}

// ─── Log Activity Sheet ──────────────────────────────────────
function LogActivitySheet({ onClose }) {
  const [type, setType] = useState('');
  const [duration, setDuration] = useState('');
  const [saving, setSaving] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState(null);

  async function handleLog() {
    if (!type || !duration) return;
    setSaving(true);

    // Double-count guard
    try {
      const check = await api.checkDuplicate(type);
      if (check.exists && !duplicateWarning) {
        setDuplicateWarning(check.existing);
        setSaving(false);
        return;
      }
    } catch { /* offline, proceed */ }

    try {
      await api.logExercise({ type, duration_min: parseInt(duration), intensity: 'moderate' });
    } catch { /* offline */ }
    setSaving(false);
    onClose();
  }

  return (
    <Sheet open={true} onClose={onClose} title="Log activity">
      <div className="px-5 pb-6 space-y-4">
        {/* Activity type chips */}
        <div>
          <p className="text-[12.5px] font-bold text-tx-3 mb-2">Activity</p>
          <div className="grid grid-cols-2 gap-2">
            {ACTIVITY_TYPES.map(at => (
              <button
                key={at.id}
                onClick={() => { setType(at.id); setDuplicateWarning(null); }}
                className="h-[52px] rounded-[13px] text-[15px] font-bold press-scale flex items-center justify-center gap-2"
                style={{
                  background: type === at.id ? 'color-mix(in oklab, var(--points) 14%, transparent)' : 'transparent',
                  border: type === at.id ? '2px solid var(--points)' : '1px solid var(--hair)',
                  color: 'var(--text)',
                }}
              >
                <span className="w-[10px] h-[10px] rounded-full" style={{ background: at.color }} />
                {at.label}
              </button>
            ))}
          </div>
        </div>

        {/* Duration */}
        <div>
          <p className="text-[12.5px] font-bold text-tx-3 mb-2">Duration</p>
          <div className="flex gap-2">
            {[20, 30, 45, 60].map(d => (
              <button
                key={d}
                onClick={() => setDuration(String(d))}
                className="flex-1 h-[48px] rounded-[12px] text-[15px] font-semibold font-num press-scale"
                style={{
                  background: duration === String(d) ? 'color-mix(in oklab, var(--points) 14%, transparent)' : 'transparent',
                  border: duration === String(d) ? '2px solid var(--points)' : '1px solid var(--hair)',
                  color: 'var(--text)',
                }}
              >
                {d}
              </button>
            ))}
          </div>
          <input
            type="number"
            inputMode="numeric"
            value={!['20','30','45','60'].includes(duration) ? duration : ''}
            onChange={e => setDuration(e.target.value)}
            placeholder="Custom minutes"
            className="mt-2 w-full px-3 py-2.5 rounded-[13px] border border-hair text-[14px] text-tx bg-card-2"
          />
        </div>

        {/* Duplicate warning */}
        {duplicateWarning && (
          <div className="p-3.5 rounded-[14px] border border-star/30 tint-cal text-[13px] text-tx-2">
            You've already logged a {duplicateWarning.type} session today ({duplicateWarning.duration_min} min).
            <button onClick={handleLog} className="block mt-2 text-points font-bold">Add a second session anyway</button>
          </div>
        )}

        <button
          onClick={handleLog}
          disabled={!type || !duration || saving}
          className="w-full h-[54px] rounded-[14px] text-[16px] font-bold press-scale disabled:opacity-40"
          style={{ background: 'var(--points)', color: 'var(--accent-surface)' }}
        >
          {saving ? 'Saving...' : 'Log it'}
        </button>
      </div>
    </Sheet>
  );
}

// ─── Helpers ─────────────────────────────────────────────────
function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr + 'T12:00:00Z');
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return days[d.getUTCDay()];
}

function formatWorkoutType(type) {
  const map = {
    fullbody_a: 'Full Body A', fullbody_b: 'Full Body B', fullbody_c: 'Full Body C',
    upper_a: 'Upper A', lower_a: 'Lower A', upper_b: 'Upper B', lower_b: 'Lower B',
    upper_c: 'Upper C', lower: 'Lower',
  };
  return map[type] || type;
}

function formatTodayLong() {
  const d = new Date();
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}

function todayStr() {
  return new Date(Date.now() + 330 * 60000).toISOString().split('T')[0];
}

function LoadingState() {
  return (
    <div className="flex justify-center items-center h-40">
      <div className="w-7 h-7 border-2 border-hair border-t-points rounded-full animate-spin" />
    </div>
  );
}
