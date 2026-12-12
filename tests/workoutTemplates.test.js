const test = require('node:test');
const assert = require('node:assert');
const { DatabaseSync } = require('node:sqlite');
const {
  referencedExerciseNames, missingExercises, getNextWorkoutType, SUCCESSOR_MAP,
} = require('../db/workoutTemplates');

function dbWith(names) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE exercises (id INTEGER PRIMARY KEY, name TEXT UNIQUE)');
  const ins = db.prepare('INSERT INTO exercises (name) VALUES (?)');
  for (const n of names) ins.run(n);
  return db;
}

test('every template name resolves against a fully seeded exercises table', () => {
  // The regression: "Reverse Pec Deck" sat in the Upper B bonus slot with no
  // matching row, so the slot was dropped from the session while the client
  // still drew it — untappable, and only discoverable mid-workout.
  const db = dbWith(referencedExerciseNames());
  assert.deepStrictEqual(missingExercises(db), []);
});

test('missingExercises names what is absent rather than failing quietly', () => {
  const all = referencedExerciseNames();
  const db = dbWith(all.filter((n) => n !== 'Rear Delt Fly'));
  assert.deepStrictEqual(missingExercises(db), ['Rear Delt Fly']);
});

test('the bonus slot of Upper B is a rear-delt movement that exists', () => {
  const names = referencedExerciseNames();
  assert.ok(names.includes('Rear Delt Fly'));
  assert.ok(!names.includes('Reverse Pec Deck'), 'the unseeded name must be gone');
  assert.ok(!names.includes('Dumbbell Overhead Extension'), 'unseeded substitute must be gone');
});

test('the rotation is a closed cycle covering all four sessions', () => {
  const seen = new Set();
  let type = 'upper_a';
  for (let i = 0; i < 4; i++) {
    assert.ok(!seen.has(type), `rotation revisits ${type} early`);
    seen.add(type);
    type = SUCCESSOR_MAP[type];
  }
  assert.strictEqual(type, 'upper_a', 'rotation must return to its start');
  assert.strictEqual(seen.size, 4);
});

test('an unknown last session restarts the rotation rather than stalling', () => {
  assert.strictEqual(getNextWorkoutType(null), 'upper_a');
  assert.strictEqual(getNextWorkoutType('something_else'), 'upper_a');
});
