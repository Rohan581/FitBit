const test = require('node:test');
const assert = require('node:assert');
const { DatabaseSync } = require('node:sqlite');

const { UPPER_C_POOLS, UPPER_A } = require('../db/workoutTemplates');
const { buildGapUpperC, nextSessionExerciseNames } = require('../routes/training');

// Every name any Upper C pool can offer, plus the Upper A template, so the
// fixture database is a faithful stand-in for a fully seeded one.
function poolNames() {
  const names = new Set();
  for (const pool of Object.values(UPPER_C_POOLS)) for (const ex of pool) names.add(ex.name);
  for (const ex of UPPER_A.exercises) names.add(ex.name);
  return [...names];
}

const MUSCLES = {
  'Pec Fly Machine (Pec Deck)': ['chest'],
  'Barbell Bench Press (Volume)': ['chest'],
  'Incline Dumbbell Press': ['chest'],
  'Assisted Pull-Up Machine': ['back'],
  'Lat Pulldown': ['back'],
  'Seated Cable Row': ['back'],
  'Dumbbell Lateral Raise': ['side_delts'],
  'Cable Lateral Raise': ['side_delts'],
  'Rear Delt Fly': ['rear_delts'],
  'Face Pull': ['rear_delts', 'upper_back'],
  'Overhead Cable Tricep Extension': ['triceps'],
  'Cable Tricep Pushdown': ['triceps'],
  'Overhead Tricep Extension': ['triceps'],
  'Cable Curl': ['biceps'],
  'Preacher Curl (EZ Bar)': ['biceps'],
  'Dumbbell Hammer Curl': ['biceps', 'forearms'],
  'Cable Crunch': ['abs'],
};

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE exercises (
      id INTEGER PRIMARY KEY, name TEXT UNIQUE, primary_muscles TEXT,
      secondary_muscles TEXT, rest_seconds INTEGER, equipment_type TEXT,
      required_equipment TEXT, load_type TEXT, load_entry TEXT,
      bar_included INTEGER, bar_weight_kg REAL);
    CREATE TABLE workout_sessions (
      id INTEGER PRIMARY KEY, date TEXT, workout_type TEXT, completed INTEGER);
    CREATE TABLE workout_sets (
      id INTEGER PRIMARY KEY, session_id INTEGER, exercise_id INTEGER,
      set_number INTEGER, weight_kg REAL, reps INTEGER);
    CREATE TABLE goal (id INTEGER PRIMARY KEY, knee_block_active INTEGER);
    INSERT INTO goal (id, knee_block_active) VALUES (1, 0);
  `);
  const ins = db.prepare(
    `INSERT INTO exercises (name, primary_muscles, secondary_muscles, rest_seconds,
       equipment_type, required_equipment, load_type, load_entry, bar_included, bar_weight_kg)
     VALUES (?, ?, '[]', 90, 'cable', '[]', 'weight', 'total', 0, 0)`);
  for (const n of poolNames()) ins.run(n, JSON.stringify(MUSCLES[n] || ['chest']));
  return db;
}

// A completed session on `date` containing `names`, 3 sets each.
function logSession(db, date, type, names) {
  const { lastInsertRowid } = db
    .prepare('INSERT INTO workout_sessions (date, workout_type, completed) VALUES (?, ?, 1)')
    .run(date, type);
  const setIns = db.prepare(
    'INSERT INTO workout_sets (session_id, exercise_id, set_number, weight_kg, reps) VALUES (?, ?, ?, 10, 10)');
  for (const n of names) {
    const id = db.prepare('SELECT id FROM exercises WHERE name = ?').get(n).id;
    for (let s = 1; s <= 3; s++) setIns.run(lastInsertRowid, id, s);
  }
  return lastInsertRowid;
}

const WEEK = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17',
  '2026-12-18', '2026-12-19', '2026-12-20'];

test('Upper C does not pick the two exercises Upper A repeats the next day', () => {
  // The bug Rohan hit twice: Upper C's successor is always Upper A, whose
  // static template carries the overhead tricep extension and the lateral
  // raise. The gap-fill chose exactly those, so the next session repeated both.
  const db = fixture();
  const result = buildGapUpperC(db, WEEK);
  const chosen = result.exercises.map((e) => e.name);

  assert.ok(!chosen.includes('Overhead Cable Tricep Extension'),
    `picked the tricep extension Upper A repeats tomorrow: ${chosen.join(', ')}`);
  assert.ok(!chosen.includes('Dumbbell Lateral Raise'),
    `picked the lateral raise Upper A repeats tomorrow: ${chosen.join(', ')}`);
});

test('every Upper C slot still resolves to a real exercise row', () => {
  const db = fixture();
  const result = buildGapUpperC(db, WEEK);
  assert.strictEqual(result.exercises.length, 4, 'a slot was silently dropped');
  for (const ex of result.exercises) {
    assert.ok(ex.exercise_id, `${ex.name} has no exercise_id — it would be untappable`);
  }
  const slots = result.exercises.map((e) => e.slot);
  assert.deepStrictEqual(slots, [1, 2, 3, 4]);
});

test('a name with no exercises row is dropped from the pool, not from the session', () => {
  // Previously a missing row hit `continue` and the whole slot vanished.
  const db = fixture();
  db.exec("DELETE FROM exercises WHERE name = 'Cable Tricep Pushdown'");
  db.exec("DELETE FROM exercises WHERE name = 'Overhead Tricep Extension'");
  const result = buildGapUpperC(db, WEEK);
  assert.strictEqual(result.exercises.length, 4, 'the triceps slot was dropped');
  // Only the colliding option is left, so it is used rather than losing the slot.
  assert.ok(result.exercises.some((e) => e.name === 'Overhead Cable Tricep Extension'));
});

test('an exercise already done this week loses to an unused one', () => {
  const db = fixture();
  logSession(db, '2026-12-14', 'upper_b', ['Pec Fly Machine (Pec Deck)']);
  const chosen = buildGapUpperC(db, WEEK).exercises.map((e) => e.name);
  assert.ok(!chosen.includes('Pec Fly Machine (Pec Deck)'),
    `repeated this week's chest exercise: ${chosen.join(', ')}`);
});

test('avoiding tomorrow never costs a slot when it is the only option left', () => {
  // Triceps narrowed to the one name Upper A also uses, and that name already
  // done this week. Both preferences point away from it; the slot must survive.
  const db = fixture();
  db.exec("DELETE FROM exercises WHERE name IN ('Cable Tricep Pushdown','Overhead Tricep Extension')");
  logSession(db, '2026-12-14', 'upper_a', ['Overhead Cable Tricep Extension']);
  const result = buildGapUpperC(db, WEEK);
  assert.strictEqual(result.exercises.length, 4);
});

test('nextSessionExerciseNames reads Upper A off the successor map', () => {
  const db = fixture();
  const names = nextSessionExerciseNames(db, 'upper_c');
  assert.ok(names.has('Overhead Cable Tricep Extension'));
  assert.ok(names.has('Dumbbell Lateral Raise'));
  assert.ok(names.has('Incline Dumbbell Press'));
});

test('every pool name has a row once the exercises table is fully seeded', () => {
  const db = fixture();
  for (const [group, pool] of Object.entries(UPPER_C_POOLS)) {
    for (const ex of pool) {
      const row = db.prepare('SELECT id FROM exercises WHERE name = ?').get(ex.name);
      assert.ok(row, `${group} pool references "${ex.name}", which has no row`);
    }
  }
});
