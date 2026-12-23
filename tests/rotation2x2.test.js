const test = require('node:test');
const assert = require('node:assert');
const { DatabaseSync } = require('node:sqlite');
const { getMondayIST, todayIST } = require('../dateUtils');
const {
  ROTATION, SUCCESSOR_MAP, OPTIONAL_WORKOUTS, LOWER_B, UPPER_C,
  getWorkoutByType, referencedExerciseNames,
} = require('../db/workoutTemplates');
const { resolveNextWorkout } = require('../routes/training');

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE workout_sessions (
      id INTEGER PRIMARY KEY, date TEXT, workout_type TEXT,
      completed INTEGER, logged_at TEXT);
    CREATE TABLE goal (id INTEGER PRIMARY KEY, knee_block_active INTEGER);
    INSERT INTO goal (id, knee_block_active) VALUES (1, 0);
  `);
  return db;
}

const MONDAY = getMondayIST(todayIST());
function day(offset) {
  const d = new Date(MONDAY + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().split('T')[0];
}
function complete(db, date, type) {
  db.prepare(
    'INSERT INTO workout_sessions (date, workout_type, completed, logged_at) VALUES (?, ?, 1, ?)'
  ).run(date, type, `${date} 10:00:00`);
}
const next = (db) => resolveNextWorkout(db).workout.type;

test('the rotation is two upper and two lower', () => {
  const types = ROTATION.map((w) => w.type);
  assert.deepStrictEqual(types, ['upper_a', 'lower_a', 'upper_b', 'lower_b']);
  assert.strictEqual(types.filter((t) => t.startsWith('upper')).length, 2);
  assert.strictEqual(types.filter((t) => t.startsWith('lower')).length, 2);
});

test('a four-session week delivers both uppers and both lowers', () => {
  const db = fixture();
  const done = [];
  for (let i = 0; i < 4; i++) {
    const t = next(db);
    done.push(t);
    complete(db, day(i), t);
  }
  assert.deepStrictEqual(done, ['upper_a', 'lower_a', 'upper_b', 'lower_b']);
  assert.strictEqual(next(db), 'upper_a', 'the cycle did not wrap');
});

test('Lower B is a real lower-body day, not the old mislabelled Upper C', () => {
  assert.strictEqual(LOWER_B.type, 'lower_b');
  assert.strictEqual(UPPER_C.type, 'upper_c');
  const muscles = LOWER_B.exercises.map((e) => e.primary_muscle);
  for (const m of muscles) {
    assert.ok(['quads', 'hamstrings', 'glutes', 'calves', 'lower_back'].includes(m),
      `${m} is not a lower-body muscle`);
  }
});

test('no Smith machine squat anywhere in the lower days', () => {
  // Rohan asked for it out while his knee settles.
  for (const w of ROTATION) {
    for (const ex of w.exercises) {
      assert.notStrictEqual(ex.name, 'Smith Machine Squat', `${w.type} still has it`);
    }
  }
});

test('Upper C is startable but sits outside the rotation', () => {
  assert.ok(OPTIONAL_WORKOUTS.includes('upper_c'));
  assert.ok(!ROTATION.some((w) => w.type === 'upper_c'), 'upper_c is still in the rotation');
  assert.ok(!Object.keys(SUCCESSOR_MAP).includes('upper_c'), 'upper_c still has a successor');
  assert.strictEqual(getWorkoutByType('upper_c', false).type, 'upper_c',
    'upper_c can no longer be resolved at all');
});

test('an Upper C mid-week does not move the rotation along', () => {
  // The point of an optional day: Rohan must not lose his place by doing one.
  const db = fixture();
  complete(db, MONDAY, 'upper_a');
  assert.strictEqual(next(db), 'lower_a');

  complete(db, day(1), 'upper_c');
  assert.strictEqual(next(db), 'lower_a', 'the extra session advanced the rotation');

  complete(db, day(2), 'lower_a');
  assert.strictEqual(next(db), 'upper_b');
});

test('a week containing only Upper C still opens on Upper A', () => {
  const db = fixture();
  complete(db, MONDAY, 'upper_c');
  assert.strictEqual(next(db), 'upper_a');
});

test('the weekly reset still holds', () => {
  const db = fixture();
  const lastWeek = (o) => {
    const d = new Date(MONDAY + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() - 7 + o);
    return d.toISOString().split('T')[0];
  };
  complete(db, lastWeek(0), 'upper_a');
  complete(db, lastWeek(2), 'lower_a');
  complete(db, lastWeek(4), 'upper_b');
  assert.strictEqual(next(db), 'upper_a', 'last week carried over');
});

test('every exercise the templates name is still covered by the boot check', () => {
  const names = referencedExerciseNames();
  for (const ex of LOWER_B.exercises) {
    assert.ok(names.includes(ex.name), `${ex.name} is invisible to missingExercises()`);
  }
  for (const ex of UPPER_C.exercises) {
    assert.ok(names.includes(ex.name), `${ex.name} is invisible to missingExercises()`);
  }
});

test('knee-block mode still advances past Upper C', () => {
  // Upper C is optional in the normal rotation but is the knee-block cycle's
  // fourth day. Treating it as optional there would serve it forever.
  const db = fixture();
  db.exec('UPDATE goal SET knee_block_active = 1');
  complete(db, MONDAY, 'upper_a');
  complete(db, day(1), 'lower_a');
  complete(db, day(2), 'upper_b');
  assert.strictEqual(next(db), 'upper_c');
  complete(db, day(3), 'upper_c');
  assert.strictEqual(next(db), 'upper_a', 'knee-block rotation stuck on upper_c');
});
