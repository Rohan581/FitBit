// Read-only MCP tools over the FitBit database.
//
// Scope decision: the money/finance side of the app (fin_* and money_* tables)
// is NOT exposed. Rohan asked to read his fitness data; bank transactions and
// card bills are a separate consent, so they stay behind the allowlist until he
// says otherwise. Internal tables (push subscriptions, oauth_*) are out too —
// they are plumbing, and oauth_tokens holds credentials.
const READABLE = new Set([
  'food_logs', 'foods', 'saved_meals',
  'weight_logs', 'measurement_logs', 'milestones', 'weekly_summary', 'goal',
  'workout_sessions', 'session_exercises', 'workout_sets', 'exercises',
  'exercise_logs', 'gym_equipment',
  'sleep_logs', 'water_logs', 'step_logs', 'health_workouts',
  'recipes', 'recipe_batches',
]);

const MAX_ROWS = 500;

// ─── Helpers ──────────────────────────────────────────────────────────────────

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const r1 = (n) => (n === null || n === undefined ? null : Math.round(n * 10) / 10);
const clampInt = (v, lo, hi, dflt) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(hi, Math.max(lo, Math.round(n)));
};

function tableColumns(db, table) {
  // PRAGMA cannot be parameterised, hence the allowlist check at every caller.
  return db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => ({
    name: c.name, type: c.type, notnull: !!c.notnull, default: c.dflt_value,
  }));
}

function existingTables(db) {
  const rows = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
  return rows.map((r) => r.name).filter((n) => READABLE.has(n)).sort();
}

/**
 * Decide whether a SELECT may run.
 *
 * The connection is opened read-only, so writes are impossible regardless of
 * what gets past this. What this adds is confidentiality: it keeps a query from
 * reaching the finance tables. A table cannot be read in SQLite without naming
 * it somewhere in the statement — quoting and bracketing still contain the
 * literal name — so a substring check over the blocked names is sound here.
 */
function checkSql(db, sql) {
  const text = String(sql || '').trim();
  if (!text) return { error: 'sql is required' };
  if (text.length > 4000) return { error: 'sql is too long (4000 char limit)' };

  const bare = text.replace(/;\s*$/, '');
  if (bare.includes(';')) return { error: 'only one statement per call' };
  if (!/^(select|with)\b/i.test(bare)) return { error: 'only SELECT and WITH queries are allowed' };

  const lower = bare.toLowerCase();
  // These would leak the finance schema even though they read no finance rows:
  // pragma_table_list enumerates every table in the database. Matched as a
  // prefix, because "pragma" has no word boundary before the underscore in
  // pragma_table_info and the whole pragma_* function family has to go.
  if (/\bpragma/.test(lower)) return { error: 'pragma is not available here' };
  for (const banned of ['attach', 'sqlite_master', 'sqlite_schema', 'sqlite_temp_master']) {
    if (new RegExp(`\\b${banned}\\b`).test(lower)) return { error: `${banned} is not available here` };
  }

  const present = db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view')").all();
  for (const { name } of present) {
    if (READABLE.has(name)) continue;
    if (new RegExp(`\\b${name.toLowerCase()}\\b`).test(lower)) {
      return { error: `table "${name}" is not exposed over this connector` };
    }
  }
  return { sql: bare };
}

// ─── Tool implementations ─────────────────────────────────────────────────────

function listTables(db) {
  return existingTables(db).map((table) => {
    const cols = tableColumns(db, table);
    const row = { table, rows: db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get().n };
    if (cols.some((c) => c.name === 'date')) {
      const span = db.prepare(`SELECT MIN(date) AS a, MAX(date) AS b FROM "${table}"`).get();
      if (span.a) { row.earliest = span.a; row.latest = span.b; }
    }
    row.columns = cols.map((c) => c.name);
    return row;
  });
}

function describeTable(db, { table }) {
  if (!READABLE.has(table)) {
    return { error: `unknown or unexposed table: ${table}. Call list_tables for what is available.` };
  }
  return { table, columns: tableColumns(db, table) };
}

function query(db, { sql, limit }) {
  const checked = checkSql(db, sql);
  if (checked.error) return checked;
  const cap = clampInt(limit, 1, MAX_ROWS, MAX_ROWS);
  let rows;
  try {
    rows = db.prepare(checked.sql).all();
  } catch (e) {
    return { error: `SQL error: ${e.message}` };
  }
  const out = { row_count: rows.length, rows: rows.slice(0, cap) };
  if (rows.length > cap) {
    out.truncated = true;
    out.note = `showing the first ${cap} of ${rows.length} rows`;
  }
  return out;
}

/** Targets as the app itself resolves them: an override wins over the computed value. */
function targets(db) {
  const g = db.prepare('SELECT * FROM goal WHERE id = 1').get();
  if (!g) return null;
  return {
    calories: g.calorie_override ?? g.current_calorie_target ?? null,
    protein_g: g.protein_override ?? g.current_protein_target_g ?? null,
    carbs_g: g.carb_override ?? g.current_carb_target_g ?? null,
    fat_g: g.fat_override ?? g.current_fat_target_g ?? null,
    fiber_g: g.current_fiber_target_g ?? null,
    sugar_limit_g: g.current_sugar_limit_g ?? null,
    water_ml: g.water_target_ml ?? null,
    goal_weight_kg: g.goal_weight_kg ?? null,
    target_date: g.target_date ?? null,
  };
}

function daySummary(db, { date }) {
  if (!isDate(date)) return { error: 'date must be YYYY-MM-DD' };

  const entries = db.prepare(`
    SELECT meal_type, food_name, quantity, unit_used, calories,
           protein_g, carbs_g, fat_g, fiber_g, sugar_g
    FROM food_logs WHERE date = ? ORDER BY logged_at`).all(date);

  const totals = db.prepare(`
    SELECT ROUND(SUM(calories), 1) AS calories, ROUND(SUM(protein_g), 1) AS protein_g,
           ROUND(SUM(carbs_g), 1) AS carbs_g, ROUND(SUM(fat_g), 1) AS fat_g,
           ROUND(SUM(fiber_g), 1) AS fiber_g, ROUND(SUM(sugar_g), 1) AS sugar_g
    FROM food_logs WHERE date = ?`).get(date);

  const session = db.prepare('SELECT * FROM workout_sessions WHERE date = ?').get(date);
  let training = null;
  if (session) {
    training = {
      workout_type: session.workout_type,
      completed: !!session.completed,
      duration_min: session.duration_min,
      sets: db.prepare(`
        SELECT e.name AS exercise, s.set_number, s.weight_kg, s.reps
        FROM workout_sets s LEFT JOIN exercises e ON e.id = s.exercise_id
        WHERE s.session_id = ? ORDER BY s.exercise_id, s.set_number`).all(session.id),
    };
  }

  return {
    date,
    entries,
    totals,
    targets: targets(db),
    weight_kg: db.prepare('SELECT weight_kg FROM weight_logs WHERE date = ?').get(date)?.weight_kg ?? null,
    measurements: db.prepare('SELECT waist_cm, chest_cm, hips_cm FROM measurement_logs WHERE date = ?').get(date) ?? null,
    steps: db.prepare('SELECT steps FROM step_logs WHERE date = ?').get(date)?.steps ?? null,
    water_glasses: db.prepare('SELECT glasses FROM water_logs WHERE date = ?').get(date)?.glasses ?? null,
    sleep: db.prepare('SELECT hours, quality FROM sleep_logs WHERE date = ?').get(date) ?? null,
    cardio: db.prepare('SELECT type, duration_min, intensity, notes FROM exercise_logs WHERE date = ?').all(date),
    apple_health_workouts: db.prepare(
      'SELECT type, duration_min, active_kcal, distance_km, source FROM health_workouts WHERE date = ?').all(date),
    training,
  };
}

function recentDays(db, { days } = {}) {
  const n = clampInt(days, 1, 180, 14);
  const rows = db.prepare(`
    SELECT f.date,
           ROUND(SUM(f.calories), 1) AS calories, ROUND(SUM(f.protein_g), 1) AS protein_g,
           ROUND(SUM(f.carbs_g), 1)  AS carbs_g,  ROUND(SUM(f.fat_g), 1)     AS fat_g,
           ROUND(SUM(f.fiber_g), 1)  AS fiber_g,  ROUND(SUM(f.sugar_g), 1)   AS sugar_g,
           COUNT(*) AS entries
    FROM food_logs f
    GROUP BY f.date ORDER BY f.date DESC LIMIT ?`).all(n);

  const extras = db.prepare('SELECT date, steps FROM step_logs').all();
  const stepsBy = new Map(extras.map((r) => [r.date, r.steps]));
  const weights = db.prepare('SELECT date, weight_kg FROM weight_logs').all();
  const weightBy = new Map(weights.map((r) => [r.date, r.weight_kg]));
  const sessions = db.prepare('SELECT date, workout_type, completed FROM workout_sessions').all();
  const sessionBy = new Map(sessions.map((r) => [r.date, r]));

  return {
    targets: targets(db),
    days: rows.map((d) => ({
      ...d,
      steps: stepsBy.get(d.date) ?? null,
      weight_kg: weightBy.get(d.date) ?? null,
      workout: sessionBy.has(d.date)
        ? { type: sessionBy.get(d.date).workout_type, completed: !!sessionBy.get(d.date).completed }
        : null,
    })),
  };
}

function weightTrend(db, { days } = {}) {
  const n = clampInt(days, 7, 400, 90);
  const all = db.prepare('SELECT date, weight_kg FROM weight_logs ORDER BY date').all();
  const window = all.slice(-n);

  // 7-day trailing mean, computed over the full series so the first rows of the
  // window are not distorted by a short lookback.
  const byDate = new Map(all.map((r, i) => [r.date, i]));
  const points = window.map((row) => {
    const i = byDate.get(row.date);
    const slice = all.slice(Math.max(0, i - 6), i + 1);
    const mean = slice.reduce((s, r) => s + r.weight_kg, 0) / slice.length;
    return { date: row.date, weight_kg: row.weight_kg, rolling_7d: r1(mean) };
  });

  const first = points[0];
  const last = points[points.length - 1];
  return {
    points,
    measurements: db.prepare(
      'SELECT date, waist_cm, chest_cm, hips_cm FROM measurement_logs ORDER BY date DESC LIMIT 20').all(),
    change_kg: first && last ? r1(last.rolling_7d - first.rolling_7d) : null,
    span: first && last ? { from: first.date, to: last.date } : null,
    goal_weight_kg: targets(db)?.goal_weight_kg ?? null,
  };
}

function trainingHistory(db, { limit } = {}) {
  const n = clampInt(limit, 1, 60, 10);
  const sessions = db.prepare(
    'SELECT * FROM workout_sessions ORDER BY date DESC LIMIT ?').all(n);
  const setsFor = db.prepare(`
    SELECT e.name AS exercise, s.set_number, s.weight_kg, s.reps
    FROM workout_sets s LEFT JOIN exercises e ON e.id = s.exercise_id
    WHERE s.session_id = ? ORDER BY s.exercise_id, s.set_number`);
  return {
    sessions: sessions.map((s) => ({
      date: s.date,
      workout_type: s.workout_type,
      completed: !!s.completed,
      duration_min: s.duration_min,
      sets: setsFor.all(s.id),
    })),
  };
}

function listRecipes(db, { search, limit } = {}) {
  const n = clampInt(limit, 1, 100, 40);
  const like = `%${String(search || '').toLowerCase()}%`;
  const rows = db.prepare(`
    SELECT id, title, servings, total_time_min, tags, per_serving, is_favourite, my_notes
    FROM recipes
    WHERE is_hidden = 0 AND (? = '%%' OR LOWER(title) LIKE ? OR LOWER(COALESCE(tags, '')) LIKE ?)
    ORDER BY is_favourite DESC, title LIMIT ?`).all(like, like, like, n);
  return {
    recipes: rows.map((r) => {
      let per_serving = r.per_serving;
      try { per_serving = JSON.parse(r.per_serving); } catch { /* leave as stored */ }
      return { ...r, per_serving, is_favourite: !!r.is_favourite };
    }),
  };
}

function getRecipe(db, { id, title }) {
  const row = id
    ? db.prepare('SELECT * FROM recipes WHERE id = ?').get(id)
    : db.prepare('SELECT * FROM recipes WHERE LOWER(title) LIKE ? LIMIT 1').get(`%${String(title || '').toLowerCase()}%`);
  if (!row) return { error: 'no matching recipe' };
  for (const k of ['per_serving', 'ingredients', 'steps', 'pairs_with', 'tags']) {
    try { row[k] = JSON.parse(row[k]); } catch { /* leave as stored */ }
  }
  return row;
}

// ─── Registry ─────────────────────────────────────────────────────────────────

const TOOLS = [
  {
    name: 'list_tables',
    description: 'List the FitBit database tables available to read, with row counts, date ranges and column names. Start here when you do not know the shape of the data.',
    inputSchema: { type: 'object', properties: {} },
    handler: (db) => listTables(db),
  },
  {
    name: 'describe_table',
    description: 'Column names, types and defaults for one table.',
    inputSchema: {
      type: 'object',
      properties: { table: { type: 'string', description: 'Table name from list_tables.' } },
      required: ['table'],
    },
    handler: describeTable,
  },
  {
    name: 'query',
    description: 'Run a read-only SQL SELECT against the FitBit database (SQLite). One statement, SELECT or WITH only, 500 rows max. Use this for anything the purpose-built tools do not cover.',
    inputSchema: {
      type: 'object',
      properties: {
        sql: { type: 'string', description: 'A single SELECT or WITH statement.' },
        limit: { type: 'integer', description: 'Max rows to return (default and max 500).' },
      },
      required: ['sql'],
    },
    handler: query,
  },
  {
    name: 'day_summary',
    description: 'Everything logged on one date: food entries, macro totals, current targets, weight, waist, steps, water, sleep, cardio, Apple Health workouts and the lifting session with its sets.',
    inputSchema: {
      type: 'object',
      properties: { date: { type: 'string', description: 'YYYY-MM-DD' } },
      required: ['date'],
    },
    handler: daySummary,
  },
  {
    name: 'recent_days',
    description: 'Daily macro totals for the most recent logged days, with steps, weight and whether a workout was done. Good for spotting adherence patterns.',
    inputSchema: {
      type: 'object',
      properties: { days: { type: 'integer', description: 'How many days (default 14, max 180).' } },
    },
    handler: recentDays,
  },
  {
    name: 'weight_trend',
    description: 'Weight series with a 7-day trailing average, recent body measurements, and the net change across the window.',
    inputSchema: {
      type: 'object',
      properties: { days: { type: 'integer', description: 'How many days (default 90, max 400).' } },
    },
    handler: weightTrend,
  },
  {
    name: 'training_history',
    description: 'Recent lifting sessions with every set: exercise, weight and reps. Use this to check progression on a lift.',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer', description: 'How many sessions (default 10, max 60).' } },
    },
    handler: trainingHistory,
  },
  {
    name: 'list_recipes',
    description: 'Recipes saved in the app, optionally filtered by a search term over title and tags. Returns per-serving macros and any personal notes.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string', description: 'Optional text to match in the title or tags.' },
        limit: { type: 'integer', description: 'Max recipes (default 40, max 100).' },
      },
    },
    handler: listRecipes,
  },
  {
    name: 'get_recipe',
    description: 'One recipe in full: ingredients, steps, per-serving macros and notes. Give either id or title.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer', description: 'Recipe id from list_recipes.' },
        title: { type: 'string', description: 'Part of the recipe title.' },
      },
    },
    handler: getRecipe,
  },
];

const BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

/** The tool list as MCP wants it — without the handlers. */
function toolDefinitions() {
  return TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));
}

/**
 * Run a tool. Returns { ok, result } or { ok: false, error } — never throws for
 * bad input, so the JSON-RPC layer can report tool errors as content rather
 * than protocol errors.
 */
function callTool(db, name, args) {
  const tool = BY_NAME.get(name);
  if (!tool) return { ok: false, error: `unknown tool: ${name}` };
  try {
    const result = tool.handler(db, args || {});
    if (result && result.error) return { ok: false, error: result.error };
    return { ok: true, result };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

module.exports = {
  READABLE, MAX_ROWS,
  toolDefinitions, callTool, checkSql,
  listTables, describeTable, query, daySummary, recentDays, weightTrend,
  trainingHistory, listRecipes, getRecipe, targets,
};
