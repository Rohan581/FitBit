const test = require('node:test');
const assert = require('node:assert');
const { DatabaseSync } = require('node:sqlite');
const t = require('../lib/mcpTools');

// better-sqlite3 will not build in every environment, so these run against
// node:sqlite, which exposes the same prepare/run/get/all surface.
function freshDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE food_logs (id INTEGER PRIMARY KEY, date TEXT, meal_type TEXT, food_name TEXT,
      quantity REAL, unit_used TEXT, calories REAL, protein_g REAL, carbs_g REAL, fat_g REAL,
      fiber_g REAL, sugar_g REAL, logged_at TEXT);
    CREATE TABLE weight_logs (id INTEGER PRIMARY KEY, date TEXT UNIQUE, weight_kg REAL);
    CREATE TABLE measurement_logs (id INTEGER PRIMARY KEY, date TEXT, waist_cm REAL, chest_cm REAL, hips_cm REAL);
    CREATE TABLE step_logs (id INTEGER PRIMARY KEY, date TEXT UNIQUE, steps INTEGER);
    CREATE TABLE water_logs (id INTEGER PRIMARY KEY, date TEXT, glasses INTEGER);
    CREATE TABLE sleep_logs (id INTEGER PRIMARY KEY, date TEXT, hours REAL, quality TEXT);
    CREATE TABLE exercise_logs (id INTEGER PRIMARY KEY, date TEXT, type TEXT, duration_min INTEGER,
      intensity TEXT, notes TEXT);
    CREATE TABLE health_workouts (id INTEGER PRIMARY KEY, date TEXT, type TEXT, duration_min REAL,
      active_kcal REAL, distance_km REAL, source TEXT);
    CREATE TABLE exercises (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE workout_sessions (id INTEGER PRIMARY KEY, date TEXT, workout_type TEXT,
      completed INTEGER, duration_min INTEGER);
    CREATE TABLE workout_sets (id INTEGER PRIMARY KEY, session_id INTEGER, exercise_id INTEGER,
      set_number INTEGER, weight_kg REAL, reps INTEGER);
    CREATE TABLE recipes (id INTEGER PRIMARY KEY, seed_key TEXT, title TEXT, servings REAL,
      total_time_min INTEGER, tags TEXT, per_serving TEXT, ingredients TEXT, steps TEXT,
      pairs_with TEXT, my_notes TEXT, is_favourite INTEGER DEFAULT 0, is_hidden INTEGER DEFAULT 0);
    CREATE TABLE goal (id INTEGER PRIMARY KEY, goal_weight_kg REAL, target_date TEXT,
      current_calorie_target REAL, current_protein_target_g REAL, current_carb_target_g REAL,
      current_fat_target_g REAL, current_fiber_target_g REAL, current_sugar_limit_g REAL,
      water_target_ml REAL, calorie_override REAL, protein_override REAL, carb_override REAL,
      fat_override REAL);
    -- the finance side, which must stay unreachable
    CREATE TABLE money_tx (id INTEGER PRIMARY KEY, merchant TEXT, amount REAL);
    CREATE TABLE fin_transactions (id INTEGER PRIMARY KEY, note TEXT);
    CREATE TABLE oauth_tokens (token_hash TEXT, kind TEXT);
  `);
  db.exec(`
    INSERT INTO goal (id, goal_weight_kg, target_date, current_calorie_target,
      current_protein_target_g, current_fiber_target_g, calorie_override)
      VALUES (1, 77, '2027-01-31', 2173, 170, 30, 2100);
    INSERT INTO food_logs (date, meal_type, food_name, quantity, unit_used, calories,
      protein_g, carbs_g, fat_g, fiber_g, sugar_g, logged_at) VALUES
      ('2026-12-05', 'lunch', 'Chicken curry', 250, 'g', 420, 38, 9, 26, 2, 3, '2026-12-05T13:00:00Z'),
      ('2026-12-05', 'dinner', 'White rice', 200, 'g', 260, 5, 56, 1, 1, 0, '2026-12-05T20:30:00Z'),
      ('2026-12-06', 'lunch', 'Fish curry', 300, 'g', 380, 34, 12, 20, 3, 4, '2026-12-06T13:10:00Z');
    INSERT INTO weight_logs (date, weight_kg) VALUES
      ('2026-11-30', 82.4), ('2026-12-01', 82.1), ('2026-12-02', 82.3), ('2026-12-03', 81.9),
      ('2026-12-04', 81.7), ('2026-12-05', 81.8), ('2026-12-06', 81.5);
    INSERT INTO measurement_logs (date, waist_cm) VALUES ('2026-12-06', 94.6);
    INSERT INTO step_logs (date, steps) VALUES ('2026-12-05', 8412), ('2026-12-06', 6190);
    INSERT INTO water_logs (date, glasses) VALUES ('2026-12-05', 7);
    INSERT INTO sleep_logs (date, hours, quality) VALUES ('2026-12-05', 7.5, 'good');
    INSERT INTO exercises (id, name) VALUES (1, 'Incline DB Press'), (2, 'Cable Crunch');
    INSERT INTO workout_sessions (id, date, workout_type, completed, duration_min)
      VALUES (1, '2026-12-05', 'upper_a', 1, 52);
    INSERT INTO workout_sets (session_id, exercise_id, set_number, weight_kg, reps) VALUES
      (1, 1, 1, 22.5, 10), (1, 1, 2, 22.5, 9), (1, 2, 1, 25, 15);
    INSERT INTO recipes (id, title, servings, total_time_min, tags, per_serving, ingredients, steps,
      pairs_with, my_notes, is_favourite, is_hidden) VALUES
      (1, 'Bang Bang Chicken Tenders', 2, 30, '["chicken","high-protein"]',
       '{"calories":410,"protein_g":48}', '["chicken breast 300 g","panko 40 g"]', '["Coat","Air fry"]',
       '[]', 'Needs more heat', 1, 0),
      (2, 'Hidden Thing', 1, 5, '[]', '{}', '[]', '[]', '[]', NULL, 0, 1);
    INSERT INTO money_tx (merchant, amount) VALUES ('Swiggy', 480);
  `);
  return db;
}

// ─── SQL gate ─────────────────────────────────────────────────────────────────

test('query rejects anything that is not a SELECT or WITH', () => {
  const db = freshDb();
  for (const sql of [
    'DELETE FROM food_logs',
    'UPDATE food_logs SET calories = 0',
    'INSERT INTO food_logs (date) VALUES (\'2026-01-01\')',
    'DROP TABLE food_logs',
    'CREATE TABLE evil (x INT)',
  ]) {
    const out = t.query(db, { sql });
    assert.ok(out.error, `should have rejected: ${sql}`);
  }
});

test('query allows SELECT and WITH', () => {
  const db = freshDb();
  assert.strictEqual(t.query(db, { sql: 'SELECT COUNT(*) AS n FROM food_logs' }).rows[0].n, 3);
  const cte = t.query(db, { sql: 'WITH d AS (SELECT date FROM food_logs) SELECT COUNT(*) AS n FROM d' });
  assert.strictEqual(cte.rows[0].n, 3);
});

test('query refuses a second statement', () => {
  const db = freshDb();
  const out = t.query(db, { sql: 'SELECT 1; DELETE FROM food_logs' });
  assert.match(out.error, /one statement/);
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM food_logs').get().n, 3);
});

test('query tolerates a single trailing semicolon', () => {
  const db = freshDb();
  assert.strictEqual(t.query(db, { sql: 'SELECT 1 AS one;' }).rows[0].one, 1);
});

test('finance and credential tables are unreachable, however they are spelled', () => {
  const db = freshDb();
  for (const sql of [
    'SELECT * FROM money_tx',
    'SELECT * FROM "money_tx"',
    'SELECT * FROM [money_tx]',
    'SELECT * FROM MONEY_TX',
    'SELECT (SELECT SUM(amount) FROM money_tx) AS total',
    'WITH x AS (SELECT * FROM fin_transactions) SELECT * FROM x',
    'SELECT * FROM oauth_tokens',
    'SELECT * FROM food_logs JOIN money_tx ON 1=1',
  ]) {
    const out = t.query(db, { sql });
    assert.ok(out.error, `should have blocked: ${sql}`);
    assert.match(out.error, /not exposed/);
  }
});

test('schema introspection is blocked so finance table names stay private', () => {
  const db = freshDb();
  assert.ok(t.query(db, { sql: 'SELECT name FROM sqlite_master' }).error);
  assert.ok(t.query(db, { sql: 'SELECT * FROM sqlite_schema' }).error);
  // The pragma_* table-valued functions are the sharp edge here: table_list
  // enumerates every table in the file, allowlist or not.
  assert.ok(t.query(db, { sql: "SELECT * FROM pragma_table_info('goal')" }).error);
  assert.ok(t.query(db, { sql: 'SELECT * FROM pragma_table_list' }).error);
  assert.ok(t.query(db, { sql: 'PRAGMA table_list' }).error);
});

test('query caps rows and reports the truncation', () => {
  const db = freshDb();
  const out = t.query(db, { sql: 'SELECT * FROM food_logs', limit: 2 });
  assert.strictEqual(out.rows.length, 2);
  assert.strictEqual(out.row_count, 3);
  assert.ok(out.truncated);
});

test('a broken query returns the SQL error rather than throwing', () => {
  const db = freshDb();
  const out = t.query(db, { sql: 'SELECT nope FROM food_logs' });
  assert.match(out.error, /SQL error/);
});

// ─── Discovery tools ──────────────────────────────────────────────────────────

test('list_tables shows only allowlisted tables, with date spans', () => {
  const db = freshDb();
  const rows = t.listTables(db);
  const names = rows.map((r) => r.table);
  assert.ok(names.includes('food_logs'));
  assert.ok(!names.includes('money_tx'));
  assert.ok(!names.includes('fin_transactions'));
  assert.ok(!names.includes('oauth_tokens'));
  const food = rows.find((r) => r.table === 'food_logs');
  assert.strictEqual(food.rows, 3);
  assert.strictEqual(food.earliest, '2026-12-05');
  assert.strictEqual(food.latest, '2026-12-06');
});

test('describe_table refuses a table outside the allowlist', () => {
  const db = freshDb();
  assert.ok(t.describeTable(db, { table: 'money_tx' }).error);
  const cols = t.describeTable(db, { table: 'weight_logs' }).columns.map((c) => c.name);
  assert.deepStrictEqual(cols, ['id', 'date', 'weight_kg']);
});

// ─── Convenience tools ────────────────────────────────────────────────────────

test('targets prefer an override over the computed value', () => {
  const db = freshDb();
  const g = t.targets(db);
  assert.strictEqual(g.calories, 2100); // override, not 2173
  assert.strictEqual(g.protein_g, 170); // no override set
});

test('day_summary gathers every stream for the date', () => {
  const db = freshDb();
  const d = t.daySummary(db, { date: '2026-12-05' });
  assert.strictEqual(d.entries.length, 2);
  assert.strictEqual(d.totals.calories, 680);
  assert.strictEqual(d.totals.protein_g, 43);
  assert.strictEqual(d.weight_kg, 81.8);
  assert.strictEqual(d.steps, 8412);
  assert.strictEqual(d.water_glasses, 7);
  assert.strictEqual(d.sleep.hours, 7.5);
  assert.strictEqual(d.training.workout_type, 'upper_a');
  assert.strictEqual(d.training.sets.length, 3);
  assert.strictEqual(d.training.sets[0].exercise, 'Incline DB Press');
  assert.strictEqual(d.targets.calories, 2100);
});

test('day_summary on an empty date returns nulls, not an error', () => {
  const db = freshDb();
  const d = t.daySummary(db, { date: '2026-01-01' });
  assert.deepStrictEqual(d.entries, []);
  assert.strictEqual(d.weight_kg, null);
  assert.strictEqual(d.training, null);
});

test('day_summary validates the date format', () => {
  const db = freshDb();
  assert.ok(t.daySummary(db, { date: '5 Dec' }).error);
  assert.ok(t.daySummary(db, {}).error);
});

test('recent_days returns newest first with steps and workout attached', () => {
  const db = freshDb();
  const out = t.recentDays(db, { days: 7 });
  assert.strictEqual(out.days[0].date, '2026-12-06');
  assert.strictEqual(out.days[1].steps, 8412);
  assert.strictEqual(out.days[1].workout.type, 'upper_a');
  assert.strictEqual(out.days[0].workout, null);
});

test('weight_trend computes a trailing average and the net change', () => {
  const db = freshDb();
  const out = t.weightTrend(db, { days: 7 });
  assert.strictEqual(out.points.length, 7);
  // First point has only itself in the lookback.
  assert.strictEqual(out.points[0].rolling_7d, 82.4);
  // Last point averages all seven readings.
  const mean = (82.4 + 82.1 + 82.3 + 81.9 + 81.7 + 81.8 + 81.5) / 7;
  assert.strictEqual(out.points[6].rolling_7d, Math.round(mean * 10) / 10);
  assert.strictEqual(out.span.from, '2026-11-30');
  assert.strictEqual(out.span.to, '2026-12-06');
  assert.strictEqual(out.measurements[0].waist_cm, 94.6);
  assert.strictEqual(out.goal_weight_kg, 77);
});

test('training_history returns sets per session', () => {
  const db = freshDb();
  const out = t.trainingHistory(db, { limit: 5 });
  assert.strictEqual(out.sessions.length, 1);
  assert.strictEqual(out.sessions[0].sets.length, 3);
  assert.strictEqual(out.sessions[0].completed, true);
});

test('list_recipes hides hidden recipes and parses the macro JSON', () => {
  const db = freshDb();
  const out = t.listRecipes(db, {});
  assert.strictEqual(out.recipes.length, 1);
  assert.strictEqual(out.recipes[0].per_serving.protein_g, 48);
  assert.strictEqual(out.recipes[0].is_favourite, true);
});

test('list_recipes searches title and tags', () => {
  const db = freshDb();
  assert.strictEqual(t.listRecipes(db, { search: 'bang' }).recipes.length, 1);
  assert.strictEqual(t.listRecipes(db, { search: 'high-protein' }).recipes.length, 1);
  assert.strictEqual(t.listRecipes(db, { search: 'biryani' }).recipes.length, 0);
});

test('get_recipe works by id or partial title and parses its JSON columns', () => {
  const db = freshDb();
  const byId = t.getRecipe(db, { id: 1 });
  assert.strictEqual(byId.title, 'Bang Bang Chicken Tenders');
  assert.strictEqual(byId.ingredients.length, 2);
  assert.strictEqual(byId.steps[1], 'Air fry');
  assert.strictEqual(t.getRecipe(db, { title: 'bang bang' }).id, 1);
  assert.ok(t.getRecipe(db, { title: 'nothing like this' }).error);
});

// ─── Registry ─────────────────────────────────────────────────────────────────

test('every tool definition is well formed', () => {
  for (const def of t.toolDefinitions()) {
    assert.ok(def.name && typeof def.name === 'string');
    assert.ok(def.description && def.description.length > 20, `${def.name} needs a real description`);
    assert.strictEqual(def.inputSchema.type, 'object');
    assert.ok(!('handler' in def), 'handlers must not be sent to the client');
    for (const req of def.inputSchema.required || []) {
      assert.ok(def.inputSchema.properties[req], `${def.name}: required "${req}" has no schema`);
    }
  }
});

test('callTool reports an unknown tool without throwing', () => {
  const db = freshDb();
  const out = t.callTool(db, 'delete_everything', {});
  assert.strictEqual(out.ok, false);
  assert.match(out.error, /unknown tool/);
});

test('callTool turns a tool-level error into ok:false', () => {
  const db = freshDb();
  assert.strictEqual(t.callTool(db, 'day_summary', { date: 'nope' }).ok, false);
  assert.strictEqual(t.callTool(db, 'day_summary', { date: '2026-12-05' }).ok, true);
});

test('callTool defaults missing arguments', () => {
  const db = freshDb();
  const out = t.callTool(db, 'recent_days', undefined);
  assert.strictEqual(out.ok, true);
  assert.ok(out.result.days.length > 0);
});
