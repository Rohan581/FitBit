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
    CREATE TABLE session_exercises (id INTEGER PRIMARY KEY, session_id INTEGER, slot INTEGER,
      planned_exercise_id INTEGER, actual_exercise_id INTEGER, was_swapped INTEGER, is_bonus INTEGER);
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
    CREATE TABLE money_tx (id INTEGER PRIMARY KEY, source_id TEXT, source TEXT, bank TEXT,
      instrument TEXT, last4 TEXT, direction TEXT, amount REAL, payee_raw TEXT, payee TEXT,
      date TEXT, time TEXT, channel TEXT, hint TEXT, type TEXT, fund TEXT, category TEXT);
    CREATE TABLE money_settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE money_unparsed (id INTEGER PRIMARY KEY, source_id TEXT, source TEXT,
      subject TEXT, snippet TEXT, date TEXT);
    CREATE TABLE fin_transactions (id INTEGER PRIMARY KEY, note TEXT);
    -- credentials and plumbing, which must stay unreachable
    CREATE TABLE oauth_tokens (token_hash TEXT, kind TEXT);
    CREATE TABLE push_subscriptions (id INTEGER PRIMARY KEY, endpoint TEXT, keys_json TEXT);
  `);
  db.exec(`
    INSERT INTO goal (id, goal_weight_kg, target_date, current_calorie_target,
      current_protein_target_g, current_fiber_target_g, calorie_override)
      VALUES (1, 77, '2027-01-31', 2173, 170, 30, 0);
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
    INSERT INTO money_settings (key, value) VALUES ('settings', '{"cap":45000,"rent":28000,"salary":150000}');
    INSERT INTO money_tx (date, time, payee, payee_raw, amount, direction, type, fund, category,
      bank, instrument, last4, channel, source) VALUES
      -- November
      ('2026-11-04', '13:02', 'Swiggy',   'SWIGGY LIMITED',  480,   'out', 'spend', NULL, 'Food delivery and eating out', 'HDFC', 'card', '4521', 'upi', 'HDFC'),
      ('2026-11-09', '20:11', 'Blinkit',  'BLINKIT',         1250,  'out', 'spend', NULL, 'Groceries', 'HDFC', 'card', '4521', 'upi', 'HDFC'),
      ('2026-11-22', '09:40', 'Uber',     'UBER INDIA',      320,   'out', 'spend', NULL, 'Transport', 'ICICI', 'card', '8890', 'card', 'ICICI'),
      -- December
      ('2026-12-01', '10:00', 'Landlord', 'RENT TFR',        28000, 'out', 'rent_payment', NULL, NULL, 'HDFC', 'account', '4521', 'neft', 'HDFC'),
      ('2026-12-01', '09:00', 'Vyapar',   'SALARY CREDIT',   150000,'in',  'salary_credit', NULL, NULL, 'HDFC', 'account', '4521', 'neft', 'HDFC'),
      ('2026-12-02', '21:15', 'Swiggy',   'SWIGGY LIMITED',  1680,  'out', 'spend', NULL, 'Food delivery and eating out', 'HDFC', 'card', '4521', 'upi', 'HDFC'),
      ('2026-12-03', '12:00', 'Zerodha',  'ZERODHA BROKING', 25000, 'out', 'invested', NULL, NULL, 'HDFC', 'account', '4521', 'neft', 'HDFC'),
      ('2026-12-04', '19:30', 'Meghana',  'MEGHANA FOODS',   760,   'out', 'spend', NULL, 'Food delivery and eating out', 'ICICI', 'card', '8890', 'card', 'ICICI'),
      ('2026-12-05', '11:00', 'Amazon',   'AMAZON PAY',      3400,  'out', 'spend', NULL, 'Shopping', 'HDFC', 'card', '4521', 'card', 'HDFC'),
      ('2026-12-05', '08:00', 'RD',       'RECURRING DEP',   10000, 'out', 'saved', 'emergency', NULL, 'HDFC', 'account', '4521', 'neft', 'HDFC'),
      ('2026-12-06', '14:20', 'Unknown',  'SOME SHOP',       540,   'out', 'spend', NULL, NULL, 'HDFC', 'card', '4521', 'card', 'HDFC'),
      -- a duplicate that must never be counted
      ('2026-12-05', '11:00', 'Amazon',   'AMAZON PAY',      3400,  'out', 'duplicate', NULL, NULL, 'HDFC', 'card', '4521', 'card', 'HDFC');
    INSERT INTO money_unparsed (source_id, source, subject, snippet, date)
      VALUES ('m1', 'HDFC', 'USD 40 at Steam: no exchange rate set', '', '2026-12-03');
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

test('credential and plumbing tables are unreachable, however they are spelled', () => {
  const db = freshDb();
  for (const sql of [
    'SELECT * FROM oauth_tokens',
    'SELECT * FROM "oauth_tokens"',
    'SELECT * FROM [oauth_tokens]',
    'SELECT * FROM OAUTH_TOKENS',
    'SELECT (SELECT COUNT(*) FROM oauth_tokens) AS n',
    'WITH x AS (SELECT * FROM push_subscriptions) SELECT * FROM x',
    'SELECT * FROM food_logs JOIN oauth_tokens ON 1=1',
  ]) {
    const out = t.query(db, { sql });
    assert.ok(out.error, `should have blocked: ${sql}`);
    assert.match(out.error, /not exposed/);
  }
});

test('money tables are readable now that they are in scope', () => {
  const db = freshDb();
  const out = t.query(db, { sql: "SELECT SUM(amount) AS s FROM money_tx WHERE type = 'spend'" });
  assert.ok(!out.error, out.error);
  assert.strictEqual(out.rows[0].s, 8430);
});

test('a table added by a later migration is readable without a code change', () => {
  // This is the bug the denylist replaced: tdee_history, rest_days and
  // workout_cardio are created by migrations and were invisible because the
  // hand-written allowlist never mentioned them.
  const db = freshDb();
  db.exec('CREATE TABLE tdee_history (id INTEGER PRIMARY KEY, date TEXT, observed_tdee REAL)');
  db.exec("INSERT INTO tdee_history (date, observed_tdee) VALUES ('2026-12-04', 3120)");
  const out = t.query(db, { sql: 'SELECT observed_tdee FROM tdee_history' });
  assert.ok(!out.error, out.error);
  assert.strictEqual(out.rows[0].observed_tdee, 3120);
  assert.ok(t.listTables(db).some((r) => r.table === 'tdee_history'));
});

test('a future table whose name suggests secrets is blocked by the pattern', () => {
  const db = freshDb();
  for (const name of ['api_keys', 'gmail_tokens', 'user_credentials', 'app_secrets']) {
    db.exec(`CREATE TABLE ${name} (id INTEGER PRIMARY KEY, v TEXT)`);
    assert.ok(t.isBlocked(name), `${name} should be blocked by the name pattern`);
    assert.ok(t.query(db, { sql: `SELECT * FROM ${name}` }).error, `${name} should not be queryable`);
    assert.ok(!t.listTables(db).some((r) => r.table === name), `${name} should not be listed`);
  }
});

test('the name pattern does not collide with the app\'s own vocabulary', () => {
  // "session" was in the pattern and blocked these two outright, which reads as
  // missing data rather than a blocked table.
  const db = freshDb();
  for (const name of ['workout_sessions', 'session_exercises', 'sessions']) {
    assert.ok(!t.isBlocked(name), `${name} must stay readable`);
  }
  assert.ok(!t.query(db, { sql: 'SELECT COUNT(*) AS n FROM workout_sessions' }).error);
  assert.ok(!t.query(db, { sql: 'SELECT COUNT(*) AS n FROM session_exercises' }).error);
});

test("SQLite's own bookkeeping tables are not presented as app data", () => {
  const db = freshDb();
  // food_logs has an INTEGER PRIMARY KEY, so sqlite_sequence exists.
  assert.ok(!t.listTables(db).some((r) => /^sqlite_/.test(r.table)));
  assert.ok(t.describeTable(db, { table: 'sqlite_sequence' }).error);
});

test('describe_table rejects a table that does not exist', () => {
  const db = freshDb();
  assert.ok(t.describeTable(db, { table: 'not_a_real_table' }).error);
});

test('schema introspection is blocked so credential table names stay private', () => {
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
  assert.ok(names.includes('money_tx'));
  assert.ok(!names.includes('oauth_tokens'));
  assert.ok(!names.includes('push_subscriptions'));
  const food = rows.find((r) => r.table === 'food_logs');
  assert.strictEqual(food.rows, 3);
  assert.strictEqual(food.earliest, '2026-12-05');
  assert.strictEqual(food.latest, '2026-12-06');
});

test('describe_table refuses a table outside the allowlist', () => {
  const db = freshDb();
  assert.ok(t.describeTable(db, { table: 'oauth_tokens' }).error);
  assert.ok(!t.describeTable(db, { table: 'money_tx' }).error);
  const cols = t.describeTable(db, { table: 'weight_logs' }).columns.map((c) => c.name);
  assert.deepStrictEqual(cols, ['id', 'date', 'weight_kg']);
});

// ─── Convenience tools ────────────────────────────────────────────────────────

test('targets read current_*, since *_override is a flag and not a value', () => {
  const db = freshDb();
  const g = t.targets(db);
  // calorie_override = 0 means "recalibration may update this", not "target 0".
  assert.strictEqual(g.calories, 2173);
  assert.strictEqual(g.protein_g, 170);
  assert.deepStrictEqual(g.manually_pinned, []);
});

test('a set override flag pins the target without becoming the target', () => {
  const db = freshDb();
  db.prepare('UPDATE goal SET calorie_override = 1 WHERE id = 1').run();
  const g = t.targets(db);
  assert.strictEqual(g.calories, 2173, 'must not report the flag value as kcal');
  assert.deepStrictEqual(g.manually_pinned, ['calorie']);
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
  assert.strictEqual(d.targets.calories, 2173);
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

// ─── Money ────────────────────────────────────────────────────────────────────

test('money_month separates spend from transfers, saving and income', () => {
  const db = freshDb();
  const m = t.moneyMonth(db, { month: '2026-12' });
  assert.strictEqual(m.month, '2026-12');
  // 1680 + 760 + 3400 + 540 — rent, salary, investment and saving are not spend.
  assert.strictEqual(m.spend_total, 6380);
  assert.strictEqual(m.salary_credited, 150000);
  assert.strictEqual(m.rent_paid, 28000);
  assert.strictEqual(m.invested, 25000);
  assert.strictEqual(m.saved, 10000);
});

test('money_month never counts a row the de-duper flagged', () => {
  const db = freshDb();
  const m = t.moneyMonth(db, { month: '2026-12' });
  assert.strictEqual(m.duplicates_excluded, 1);
  // The duplicate is another 3400 Amazon charge; counting it would give 9780.
  assert.strictEqual(m.spend_total, 6380);
  const shopping = m.by_category.find((c) => c.category === 'Shopping');
  assert.strictEqual(shopping.amount, 3400);
  assert.strictEqual(shopping.n, 1);
});

test('money_month reports spend against the cap', () => {
  const db = freshDb();
  const m = t.moneyMonth(db, { month: '2026-12' });
  assert.strictEqual(m.monthly_cap, 45000);
  assert.strictEqual(m.over_under_cap, 6380 - 45000);
});

test('money_month buckets uncategorised spend rather than dropping it', () => {
  const db = freshDb();
  const m = t.moneyMonth(db, { month: '2026-12' });
  const unc = m.by_category.find((c) => c.category === 'Uncategorised');
  assert.strictEqual(unc.amount, 540);
  assert.strictEqual(m.by_category.reduce((s, c) => s + c.amount, 0), m.spend_total);
});

test('money_month ranks the biggest spends and surfaces unparsed emails', () => {
  const db = freshDb();
  const m = t.moneyMonth(db, { month: '2026-12' });
  assert.strictEqual(m.biggest_spends[0].payee, 'Amazon');
  assert.strictEqual(m.biggest_spends[0].amount, 3400);
  assert.strictEqual(m.unparsed_emails, 1);
});

test('money_month defaults to the latest month with data and validates the format', () => {
  const db = freshDb();
  assert.strictEqual(t.moneyMonth(db, {}).month, '2026-12');
  assert.ok(t.moneyMonth(db, { month: 'December' }).error);
  assert.ok(t.moneyMonth(db, { month: '2026-13' }).error);
});

test('money_month on a month with no data returns zeros, not an error', () => {
  const db = freshDb();
  const m = t.moneyMonth(db, { month: '2026-01' });
  assert.strictEqual(m.spend_total, 0);
  assert.deepStrictEqual(m.by_category, []);
});

test('list_transactions filters and reports the matched total', () => {
  const db = freshDb();
  const food = t.listTransactions(db, { category: 'Food delivery and eating out' });
  assert.strictEqual(food.matched, 3);
  assert.strictEqual(food.matched_amount, 480 + 1680 + 760);

  const swiggy = t.listTransactions(db, { search: 'swiggy' });
  assert.strictEqual(swiggy.matched, 2);

  const dec = t.listTransactions(db, { from: '2026-12-01', to: '2026-12-31', type: 'spend' });
  assert.strictEqual(dec.matched, 4);

  const big = t.listTransactions(db, { min_amount: 10000 });
  assert.strictEqual(big.matched, 4); // rent, salary, investment, RD
});

test('list_transactions excludes duplicates and sorts newest first', () => {
  const db = freshDb();
  const all = t.listTransactions(db, {});
  assert.ok(all.transactions.every((r) => r.type !== 'duplicate'));
  assert.strictEqual(all.matched, 11); // 12 rows minus the duplicate
  assert.strictEqual(all.transactions[0].date, '2026-12-06');
});

test('list_transactions matches the raw payee as well as the cleaned one', () => {
  const db = freshDb();
  assert.strictEqual(t.listTransactions(db, { search: 'amazon pay' }).matched, 1);
});

test('list_transactions caps rows but still reports the full match count', () => {
  const db = freshDb();
  const out = t.listTransactions(db, { limit: 2 });
  assert.strictEqual(out.returned, 2);
  assert.strictEqual(out.matched, 11);
});

test('list_transactions validates its dates', () => {
  const db = freshDb();
  assert.ok(t.listTransactions(db, { from: 'last tuesday' }).error);
  assert.ok(t.listTransactions(db, { to: '2026/12/01' }).error);
});

test('spending_trend returns months oldest-first with an average', () => {
  const db = freshDb();
  const out = t.spendingTrend(db, { months: 6 });
  assert.deepStrictEqual(out.months.map((m) => m.month), ['2026-11', '2026-12']);
  assert.strictEqual(out.months[0].spend, 480 + 1250 + 320);
  assert.strictEqual(out.months[1].spend, 6380);
  assert.strictEqual(out.average_monthly_spend, Math.round(((2050 + 6380) / 2) * 10) / 10);
  assert.strictEqual(out.monthly_cap, 45000);
});

test('spending_trend can narrow to one category', () => {
  const db = freshDb();
  const out = t.spendingTrend(db, { months: 6, category: 'Food delivery and eating out' });
  assert.strictEqual(out.category, 'Food delivery and eating out');
  assert.strictEqual(out.months.find((m) => m.month === '2026-12').spend, 1680 + 760);
  assert.strictEqual(out.by_category, null);
});

test('spending_trend excludes duplicates', () => {
  const db = freshDb();
  const out = t.spendingTrend(db, { months: 2, category: 'Shopping' });
  assert.strictEqual(out.months.find((m) => m.month === '2026-12').spend, 3400);
});

test('moneySettings survives a missing or malformed blob', () => {
  const db = freshDb();
  assert.strictEqual(t.moneySettings(db).cap, 45000);
  db.prepare("UPDATE money_settings SET value = 'not json' WHERE key = 'settings'").run();
  assert.deepStrictEqual(t.moneySettings(db), {});
  db.prepare("DELETE FROM money_settings").run();
  assert.deepStrictEqual(t.moneySettings(db), {});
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
