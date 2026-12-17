const test = require('node:test');
const assert = require('node:assert');
const { DatabaseSync } = require('node:sqlite');
const { dropStaleEmptySessions } = require('../db/database');

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE workout_sessions (
      id INTEGER PRIMARY KEY, date TEXT, workout_type TEXT, completed INTEGER);
    CREATE TABLE workout_sets (
      id INTEGER PRIMARY KEY, session_id INTEGER, exercise_id INTEGER,
      set_number INTEGER, weight_kg REAL, reps INTEGER);
    CREATE TABLE workout_cardio (
      id INTEGER PRIMARY KEY, session_id INTEGER, type TEXT, duration_min INTEGER);
    CREATE TABLE session_exercises (
      id INTEGER PRIMARY KEY, session_id INTEGER, slot INTEGER,
      planned_exercise_id INTEGER, actual_exercise_id INTEGER,
      was_swapped INTEGER, is_bonus INTEGER);
  `);
  return db;
}

function addSession(db, { date, type, completed }) {
  return db.prepare(
    'INSERT INTO workout_sessions (date, workout_type, completed) VALUES (?, ?, ?)'
  ).run(date, type, completed).lastInsertRowid;
}

function addSets(db, sessionId, n) {
  const ins = db.prepare(
    'INSERT INTO workout_sets (session_id, exercise_id, set_number, weight_kg, reps) VALUES (?, 1, ?, 15, 8)');
  for (let i = 1; i <= n; i++) ins.run(sessionId, i);
}

const ids = (db) => db.prepare('SELECT id FROM workout_sessions ORDER BY id').all().map((r) => r.id);

test('a workout in progress survives a server restart', () => {
  // 17 Dec: Rohan was three sets into Upper A when a deploy restarted the
  // server. Four unguarded migrations each ran
  // `DELETE FROM workout_sessions WHERE completed = 0` on every boot, so the
  // session and its sets were destroyed. He lost the workout.
  const db = fixture();
  const live = addSession(db, { date: '2026-12-17', type: 'upper_a', completed: 0 });
  addSets(db, live, 3);

  dropStaleEmptySessions(db, 'test');

  assert.deepStrictEqual(ids(db), [live], 'the in-progress session was deleted');
  const setCount = db.prepare('SELECT COUNT(*) AS n FROM workout_sets WHERE session_id = ?').get(live).n;
  assert.strictEqual(setCount, 3, 'logged sets were lost');
});

test('a session holding only cardio also survives', () => {
  // Cardio is logged against the session with no sets attached, so a sets-only
  // check would still have thrown away a 20-minute treadmill entry.
  const db = fixture();
  const live = addSession(db, { date: '2026-12-17', type: 'upper_a', completed: 0 });
  db.prepare('INSERT INTO workout_cardio (session_id, type, duration_min) VALUES (?, ?, ?)')
    .run(live, 'treadmill', 20);

  dropStaleEmptySessions(db, 'test');
  assert.deepStrictEqual(ids(db), [live], 'a cardio-only session was deleted');
});

test('an untouched cached session is still dropped so it re-materialises', () => {
  // The legitimate purpose: a session built from an old template that nobody
  // has logged anything into must not be served after a template change.
  const db = fixture();
  const empty = addSession(db, { date: '2026-12-17', type: 'upper_a', completed: 0 });
  db.prepare(
    'INSERT INTO session_exercises (session_id, slot, planned_exercise_id, actual_exercise_id, was_swapped, is_bonus) VALUES (?, 1, 1, 1, 0, 0)'
  ).run(empty);

  dropStaleEmptySessions(db, 'test');

  assert.deepStrictEqual(ids(db), [], 'the stale empty session should have gone');
  const slots = db.prepare('SELECT COUNT(*) AS n FROM session_exercises WHERE session_id = ?').get(empty).n;
  assert.strictEqual(slots, 0, 'its slot rows were orphaned rather than removed');
});

test('completed sessions are never touched', () => {
  const db = fixture();
  const done = addSession(db, { date: '2026-12-16', type: 'upper_c', completed: 1 });
  dropStaleEmptySessions(db, 'test');
  assert.deepStrictEqual(ids(db), [done]);
});

test('running it repeatedly is safe — the boot path runs it five times', () => {
  // Nothing guards these by version, so they fire on every boot. That is only
  // acceptable because the operation is now idempotent AND non-destructive.
  const db = fixture();
  const live = addSession(db, { date: '2026-12-17', type: 'upper_a', completed: 0 });
  addSets(db, live, 2);
  const empty = addSession(db, { date: '2026-12-17', type: 'upper_b', completed: 0 });

  for (let i = 0; i < 5; i++) dropStaleEmptySessions(db, 'test');

  assert.deepStrictEqual(ids(db), [live]);
  assert.ok(empty);
});
