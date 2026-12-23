const test = require('node:test');
const assert = require('node:assert');
const { DatabaseSync } = require('node:sqlite');
const { getMondayIST, todayIST } = require('../dateUtils');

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

function complete(db, date, type, loggedAt) {
  db.prepare(
    'INSERT INTO workout_sessions (date, workout_type, completed, logged_at) VALUES (?, ?, 1, ?)'
  ).run(date, type, loggedAt || `${date} 10:00:00`);
}

// Dates relative to the real current week, so the test tracks the clock the
// route actually reads rather than a frozen date that would rot.
const MONDAY = getMondayIST(todayIST());
const TODAY = todayIST();
function dayOfWeek(offset) {
  const d = new Date(MONDAY + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().split('T')[0];
}
const lastWeek = (offset) => {
  const d = new Date(MONDAY + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - 7 + offset);
  return d.toISOString().split('T')[0];
};

test('a week with nothing logged yet opens on Upper A', () => {
  const db = fixture();
  assert.strictEqual(resolveNextWorkout(db).workout.type, 'upper_a');
});

test('last week ending mid-cycle does not carry into this week', () => {
  // The actual complaint: the rotation chained off whatever was completed last,
  // so a week that ended on Lower A opened the next week on Upper B.
  const db = fixture();
  complete(db, lastWeek(0), 'upper_a');
  complete(db, lastWeek(2), 'lower_a');
  assert.strictEqual(resolveNextWorkout(db).workout.type, 'upper_a',
    'the new week inherited the previous week\'s position');
});

test('within a week the rotation still runs forward normally', () => {
  const db = fixture();
  complete(db, MONDAY, 'upper_a');
  assert.strictEqual(resolveNextWorkout(db).workout.type, 'lower_a');

  complete(db, dayOfWeek(1), 'lower_a');
  assert.strictEqual(resolveNextWorkout(db).workout.type, 'upper_b');

  complete(db, dayOfWeek(2), 'upper_b');
  assert.strictEqual(resolveNextWorkout(db).workout.type, 'lower_b');
});

test('a full cycle inside one week wraps back to Upper A', () => {
  const db = fixture();
  complete(db, MONDAY, 'upper_a');
  complete(db, dayOfWeek(1), 'lower_a');
  complete(db, dayOfWeek(2), 'upper_b');
  complete(db, dayOfWeek(3), 'lower_b');
  assert.strictEqual(resolveNextWorkout(db).workout.type, 'upper_a');
});

test('"last workout" still shows the real previous session on a fresh week', () => {
  // Scoping the CHAIN to this week must not blank the display field; a Monday
  // showing no last workout at all would read as data loss.
  const db = fixture();
  complete(db, lastWeek(4), 'upper_b');
  const { workout, lastCompleted } = resolveNextWorkout(db);
  assert.strictEqual(workout.type, 'upper_a');
  assert.ok(lastCompleted, 'lastCompleted was blanked');
  assert.strictEqual(lastCompleted.workout_type, 'upper_b');
  assert.strictEqual(lastCompleted.date, lastWeek(4));
});

test('an incomplete session does not advance the rotation', () => {
  const db = fixture();
  complete(db, MONDAY, 'upper_a');
  db.prepare(
    'INSERT INTO workout_sessions (date, workout_type, completed, logged_at) VALUES (?, ?, 0, ?)'
  ).run(TODAY, 'lower_a', `${TODAY} 11:00:00`);
  assert.strictEqual(resolveNextWorkout(db).workout.type, 'lower_a');
});

test('the knee-block cycle restarts weekly too', () => {
  const db = fixture();
  db.exec('UPDATE goal SET knee_block_active = 1');
  complete(db, lastWeek(3), 'upper_b');
  assert.strictEqual(resolveNextWorkout(db).workout.type, 'upper_a');
});
