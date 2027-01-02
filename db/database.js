const Database = require('better-sqlite3');
const path = require('path');
const { seedFoods, seedInitialData, toSeedKey } = require('./seed');
const { seedExercises } = require('./exerciseSeed');
const { seedRecipes } = require('./recipeSeed');

const DB_PATH = process.env.DATABASE_PATH || path.join(__dirname, '..', 'data', 'earned.db');

let db;

function getDB() {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
  }
  return db;
}

function initDB() {
  const db = getDB();

  db.exec(`
    CREATE TABLE IF NOT EXISTS foods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'other',
      serving_unit TEXT NOT NULL,
      serving_size REAL NOT NULL DEFAULT 1,
      calories REAL NOT NULL,
      protein_g REAL NOT NULL DEFAULT 0,
      carbs_g REAL NOT NULL DEFAULT 0,
      fat_g REAL NOT NULL DEFAULT 0,
      fiber_g REAL NOT NULL DEFAULT 0,
      sugar_g REAL NOT NULL DEFAULT 0,
      is_custom INTEGER NOT NULL DEFAULT 0,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      units TEXT,
      default_unit TEXT,
      seed_key TEXT UNIQUE,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS saved_meals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      items TEXT NOT NULL,
      total_calories REAL NOT NULL,
      total_protein_g REAL NOT NULL DEFAULT 0,
      total_carbs_g REAL NOT NULL DEFAULT 0,
      total_fat_g REAL NOT NULL DEFAULT 0,
      total_fiber_g REAL NOT NULL DEFAULT 0,
      total_sugar_g REAL NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS food_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      meal_type TEXT NOT NULL DEFAULT 'snack',
      food_id INTEGER,
      saved_meal_id INTEGER,
      food_name TEXT NOT NULL,
      quantity REAL NOT NULL DEFAULT 1,
      calories REAL NOT NULL,
      protein_g REAL NOT NULL DEFAULT 0,
      carbs_g REAL NOT NULL DEFAULT 0,
      fat_g REAL NOT NULL DEFAULT 0,
      fiber_g REAL NOT NULL DEFAULT 0,
      sugar_g REAL NOT NULL DEFAULT 0,
      unit_used TEXT,
      logged_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS exercise_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      type TEXT NOT NULL,
      duration_min INTEGER NOT NULL,
      intensity TEXT DEFAULT 'moderate',
      notes TEXT,
      logged_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sleep_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      hours REAL NOT NULL,
      quality TEXT DEFAULT 'ok',
      logged_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS weight_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      weight_kg REAL NOT NULL,
      logged_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS water_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL UNIQUE,
      glasses INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS weekly_summary (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      week_start TEXT NOT NULL UNIQUE,
      total_points REAL DEFAULT 0,
      threshold INTEGER DEFAULT 315,
      treat_redeemed INTEGER DEFAULT 0,
      treat_redeemed_date TEXT
    );

    CREATE TABLE IF NOT EXISTS goal (
      id INTEGER PRIMARY KEY DEFAULT 1,
      start_weight_kg REAL DEFAULT 90,
      goal_weight_kg REAL DEFAULT 78,
      start_date TEXT,
      target_date TEXT,
      height_cm REAL DEFAULT 183,
      age INTEGER DEFAULT 25,
      activity_multiplier REAL DEFAULT 1.45,
      current_calorie_target REAL DEFAULT 2240,
      current_protein_target_g REAL DEFAULT 180,
      current_fat_target_g REAL DEFAULT 62,
      current_carb_target_g REAL DEFAULT 240,
      current_fiber_target_g REAL DEFAULT 32,
      current_sugar_limit_g REAL DEFAULT 50,
      water_target_ml INTEGER DEFAULT 3000,
      last_recalibration_date TEXT,
      calorie_override INTEGER DEFAULT 0,
      protein_override INTEGER DEFAULT 0,
      fat_override INTEGER DEFAULT 0,
      carb_override INTEGER DEFAULT 0,
      weekly_point_threshold INTEGER DEFAULT 315,
      deficit_pct REAL DEFAULT 0.25,
      enable_chest_measurement INTEGER DEFAULT 0,
      enable_hips_measurement INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS milestones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      weight_kg_threshold REAL NOT NULL,
      achieved_date TEXT
    );

    CREATE TABLE IF NOT EXISTS measurement_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      waist_cm REAL NOT NULL,
      chest_cm REAL,
      hips_cm REAL,
      logged_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS exercises (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      primary_muscles TEXT NOT NULL DEFAULT '[]',
      secondary_muscles TEXT NOT NULL DEFAULT '[]',
      form_cues TEXT NOT NULL DEFAULT '[]',
      common_mistakes TEXT NOT NULL DEFAULT '[]',
      substitutes TEXT NOT NULL DEFAULT '[]',
      youtube_search_term TEXT
    );

    CREATE TABLE IF NOT EXISTS workout_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      workout_type TEXT NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0,
      duration_min INTEGER,
      logged_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS workout_sets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL,
      exercise_id INTEGER NOT NULL,
      set_number INTEGER NOT NULL,
      weight_kg REAL,
      reps INTEGER,
      FOREIGN KEY (session_id) REFERENCES workout_sessions(id) ON DELETE CASCADE,
      FOREIGN KEY (exercise_id) REFERENCES exercises(id)
    );
  `);

  // ── Wishlist Bank ──────────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS reward_bank (
      id INTEGER PRIMARY KEY DEFAULT 1,
      balance REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS reward_bank_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      delta REAL NOT NULL,
      kind TEXT NOT NULL,
      description TEXT,
      week_start TEXT
    );

    CREATE TABLE IF NOT EXISTS wishlist_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      target_amount REAL,
      purchased INTEGER DEFAULT 0,
      purchased_date TEXT
    );
  `);

  // Initialize reward_bank if empty
  const bankExists = db.prepare('SELECT id FROM reward_bank WHERE id = 1').get();
  if (!bankExists) {
    db.prepare('INSERT INTO reward_bank (id, balance) VALUES (1, 0)').run();
  }

  // ── Push notifications ─────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      endpoint TEXT NOT NULL UNIQUE,
      keys_json TEXT NOT NULL,
      measurement_reminder INTEGER DEFAULT 0,
      stale_workout INTEGER DEFAULT 0,
      food_reminder INTEGER DEFAULT 0,
      food_reminder_time TEXT DEFAULT '21:00',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS push_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      sent_at TEXT NOT NULL,
      ref_id TEXT
    );
  `);

  // Migration: add food_reminder columns to push_subscriptions
  const pushCols = db.prepare("PRAGMA table_info(push_subscriptions)").all().map(c => c.name);
  if (pushCols.length > 0 && !pushCols.includes('food_reminder')) {
    db.exec(`ALTER TABLE push_subscriptions ADD COLUMN food_reminder INTEGER DEFAULT 0`);
    db.exec(`ALTER TABLE push_subscriptions ADD COLUMN food_reminder_time TEXT DEFAULT '21:00'`);
  }

  if (pushCols.length > 0 && !pushCols.includes('goal_checkin')) {
    db.exec(`ALTER TABLE push_subscriptions ADD COLUMN goal_checkin INTEGER DEFAULT 1`);
  }

  // ── Notifications: one row per alert. (rule, ref) keeps an occasion from repeating.
  db.exec(`
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rule TEXT NOT NULL,
      ref TEXT NOT NULL,
      area TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      url TEXT NOT NULL,
      created_at TEXT NOT NULL,
      read_at TEXT,
      push_id TEXT,
      UNIQUE(rule, ref)
    );
    CREATE TABLE IF NOT EXISTS push_keys (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      public_key TEXT NOT NULL,
      private_key TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS notification_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      value TEXT NOT NULL
    );
  `);

  // ── Goals module: one JSON document per install. The plan itself is personal and
  // lives only here, never in the repo.
  db.exec(`
    CREATE TABLE IF NOT EXISTS year_plan (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      plan TEXT NOT NULL,
      rev INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `);

  // ── Finance module tables ──────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS fin_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      color_token TEXT NOT NULL DEFAULT '--oth',
      icon TEXT NOT NULL DEFAULT 'circle-ellipsis',
      monthly_budget REAL DEFAULT 0,
      sort_order INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS fin_payment_methods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL DEFAULT 'upi',
      statement_day INTEGER,
      due_day INTEGER,
      color_var TEXT DEFAULT '--fin',
      short_name TEXT,
      sort_order INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS fin_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      amount REAL NOT NULL,
      type TEXT NOT NULL DEFAULT 'expense',
      category_id INTEGER NOT NULL,
      payment_method_id INTEGER,
      merchant TEXT,
      note TEXT,
      source TEXT DEFAULT 'manual',
      import_batch_id TEXT,
      goal_id INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES fin_categories(id),
      FOREIGN KEY (payment_method_id) REFERENCES fin_payment_methods(id)
    );

    CREATE TABLE IF NOT EXISTS fin_card_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_method_id INTEGER NOT NULL,
      category_or_merchant TEXT NOT NULL,
      multiplier_text TEXT NOT NULL,
      note TEXT,
      priority INTEGER DEFAULT 0,
      FOREIGN KEY (payment_method_id) REFERENCES fin_payment_methods(id)
    );

    CREATE TABLE IF NOT EXISTS fin_points_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_method_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      delta REAL NOT NULL DEFAULT 0,
      kind TEXT NOT NULL DEFAULT 'earned',
      description TEXT,
      value_inr REAL,
      FOREIGN KEY (payment_method_id) REFERENCES fin_payment_methods(id)
    );

    CREATE TABLE IF NOT EXISTS fin_card_bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_method_id INTEGER NOT NULL,
      cycle_start TEXT NOT NULL,
      cycle_end TEXT NOT NULL,
      amount_computed REAL NOT NULL DEFAULT 0,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'upcoming',
      paid_date TEXT,
      paid_transaction_id INTEGER,
      FOREIGN KEY (payment_method_id) REFERENCES fin_payment_methods(id)
    );

    CREATE TABLE IF NOT EXISTS fin_investments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      type TEXT NOT NULL,
      instrument_name TEXT,
      amount REAL NOT NULL,
      is_recurring_template INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fin_goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      target_amount REAL NOT NULL,
      saved_amount REAL DEFAULT 0,
      target_date TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fin_merchant_category_map (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      merchant_pattern TEXT NOT NULL UNIQUE,
      category_id INTEGER NOT NULL,
      FOREIGN KEY (category_id) REFERENCES fin_categories(id)
    );

    CREATE TABLE IF NOT EXISTS fin_settings (
      id INTEGER PRIMARY KEY DEFAULT 1,
      monthly_overall_budget REAL DEFAULT 0,
      monthly_invest_target REAL DEFAULT 0,
      monthly_income_default REAL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS fin_no_spend_days (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL UNIQUE
    );
  `);

  // ── Money module (auto-filled from bank alert emails) ──────
  db.exec(`
    CREATE TABLE IF NOT EXISTS money_tx (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_id TEXT NOT NULL UNIQUE,
      source TEXT NOT NULL,
      bank TEXT NOT NULL,
      instrument TEXT NOT NULL,
      last4 TEXT,
      direction TEXT NOT NULL,
      amount REAL NOT NULL,
      payee_raw TEXT,
      payee TEXT NOT NULL,
      date TEXT NOT NULL,
      time TEXT,
      channel TEXT,
      hint TEXT,
      type TEXT NOT NULL DEFAULT 'spend',
      fund TEXT,
      category TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_money_tx_date ON money_tx(date);

    CREATE TABLE IF NOT EXISTS money_hints (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_id TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL,
      amount REAL NOT NULL,
      date TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS money_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pattern TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS money_unparsed (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_id TEXT NOT NULL UNIQUE,
      source TEXT,
      subject TEXT,
      snippet TEXT,
      date TEXT
    );

    CREATE TABLE IF NOT EXISTS money_source_seen (
      source TEXT PRIMARY KEY,
      last_seen TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS money_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
  {
    // Foreign-currency charges keep their original amount; `amount` holds the rupee estimate.
    const cols = db.prepare("PRAGMA table_info(money_tx)").all().map(c => c.name);
    if (!cols.includes('currency')) db.exec("ALTER TABLE money_tx ADD COLUMN currency TEXT");
    if (!cols.includes('amount_orig')) db.exec("ALTER TABLE money_tx ADD COLUMN amount_orig REAL");
  }
  {
    const { DEFAULT_RULES } = require('../money/classify');
    const addRule = db.prepare('INSERT OR IGNORE INTO money_rules (pattern, category, is_default) VALUES (?, ?, 1)');
    for (const [pattern, category] of DEFAULT_RULES) addRule.run(pattern, category);
  }

  // Gym equipment inventory
  db.exec(`
    CREATE TABLE IF NOT EXISTS gym_equipment (
      equipment_key TEXT PRIMARY KEY,
      available INTEGER NOT NULL DEFAULT 1
    );
  `);

  // ── Cook module ───────────────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS recipes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      seed_key TEXT UNIQUE,
      title TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'user',
      icon TEXT DEFAULT '🍽️',
      servings INTEGER NOT NULL DEFAULT 1,
      cooked_yield_g REAL,
      total_time_min INTEGER,
      tags TEXT NOT NULL DEFAULT '[]',
      per_serving TEXT NOT NULL DEFAULT '{}',
      ingredients TEXT NOT NULL DEFAULT '[]',
      steps TEXT NOT NULL DEFAULT '[]',
      notes TEXT,
      my_notes TEXT,
      portion_mode TEXT NOT NULL DEFAULT 'grams',
      pairs_with TEXT DEFAULT '[]',
      pairs_with_keys TEXT DEFAULT '[]',
      is_favourite INTEGER DEFAULT 0,
      is_hidden INTEGER DEFAULT 0,
      user_edited INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS recipe_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipe_id INTEGER NOT NULL,
      cooked_on TEXT NOT NULL,
      scale_factor REAL NOT NULL DEFAULT 1,
      portions INTEGER NOT NULL DEFAULT 1,
      measured_weight_g REAL,
      finished INTEGER DEFAULT 0,
      FOREIGN KEY (recipe_id) REFERENCES recipes(id)
    );
  `);

  // Session-level exercise/slot tracking — planned vs actual for swap detection
  db.exec(`
    CREATE TABLE IF NOT EXISTS session_exercises (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL,
      slot INTEGER NOT NULL,
      planned_exercise_id INTEGER NOT NULL,
      actual_exercise_id INTEGER NOT NULL,
      was_swapped INTEGER DEFAULT 0,
      is_bonus INTEGER DEFAULT 0,
      FOREIGN KEY (session_id) REFERENCES workout_sessions(id) ON DELETE CASCADE,
      UNIQUE(session_id, slot)
    );
  `);

  // Run migrations for existing databases
  runMigrations(db);

  // Check if first run (for saved meal / goal / milestone seeding)
  const countBefore = db.prepare('SELECT COUNT(*) as c FROM foods').get().c;

  // Idempotent per-item food seeding — runs every startup
  seedFoods(db);

  // Seed default wishlist items if table is empty
  const wishlistCount = db.prepare('SELECT COUNT(*) as c FROM wishlist_items').get()?.c || 0;
  if (wishlistCount === 0) {
    const insertWishlist = db.prepare('INSERT INTO wishlist_items (name, target_amount) VALUES (?, ?)');
    insertWishlist.run('Casual sneakers', 12000);
    insertWishlist.run('Tom Ford Tobacco Vanille', null);
    insertWishlist.run('Leather jacket', null);
    insertWishlist.run('Ergonomic desk chair', null);
    insertWishlist.run('MacBook', null);
  }

  // First-run-only seeding (saved meal, goal, milestones)
  if (countBefore === 0) {
    seedInitialData(db);
  }

  return db;
}

// Invalidate cached sessions after a template change — WITHOUT destroying work.
//
// Four migrations each ran a bare `DELETE FROM workout_sessions WHERE
// completed = 0`. None was version-guarded (this file has no migration version
// at all; every other step is guarded by checking whether a column exists, which
// a data delete cannot be), so all four ran on EVERY boot. Any restart — a
// deploy, a Railway container recycle — silently destroyed whatever workout was
// open at that moment, along with its logged sets. Rohan lost an Upper A
// mid-session to a deploy on 17 Dec and had hit it before.
//
// The intent was only ever to drop a STALE CACHE: a session materialised from
// an older template that nobody has touched. A session carrying logged sets or
// cardio is not a cache, it is work. Those are now left alone, which makes the
// delete safe to run on every boot and removes the whole class of loss.
function dropStaleEmptySessions(db, tag) {
  try {
    const doomed = db.prepare(`
      SELECT s.id, s.date, s.workout_type FROM workout_sessions s
      WHERE s.completed = 0
        AND NOT EXISTS (SELECT 1 FROM workout_sets w WHERE w.session_id = s.id)
        AND NOT EXISTS (SELECT 1 FROM workout_cardio c WHERE c.session_id = s.id)
    `).all();
    if (doomed.length === 0) return;
    const del = db.prepare('DELETE FROM workout_sessions WHERE id = ?');
    const delSlots = db.prepare('DELETE FROM session_exercises WHERE session_id = ?');
    for (const d of doomed) { delSlots.run(d.id); del.run(d.id); }
    console.log(`[${tag}] Dropped ${doomed.length} empty session(s) to re-materialise: ` +
      doomed.map((d) => `${d.workout_type} ${d.date}`).join(', '));
  } catch (e) {
    console.error(`[${tag}] stale-session cleanup failed:`, e.message);
  }
}

function runMigrations(db) {
  // Check if fiber_g column exists on foods table
  const foodCols = db.prepare("PRAGMA table_info(foods)").all().map(c => c.name);

  if (!foodCols.includes('fiber_g')) {
    db.exec(`ALTER TABLE foods ADD COLUMN fiber_g REAL NOT NULL DEFAULT 0`);
    db.exec(`ALTER TABLE foods ADD COLUMN sugar_g REAL NOT NULL DEFAULT 0`);
  }
  if (!foodCols.includes('is_favorite')) {
    db.exec(`ALTER TABLE foods ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0`);
  }
  if (!foodCols.includes('units')) {
    db.exec(`ALTER TABLE foods ADD COLUMN units TEXT`);
    db.exec(`ALTER TABLE foods ADD COLUMN default_unit TEXT`);
  }

  // seed_key column for idempotent per-item seeding
  if (!foodCols.includes('seed_key')) {
    db.exec(`ALTER TABLE foods ADD COLUMN seed_key TEXT`);
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_foods_seed_key ON foods(seed_key) WHERE seed_key IS NOT NULL`);
    // Backfill seed_keys for existing non-custom foods
    const unseeded = db.prepare(`SELECT id, name FROM foods WHERE is_custom = 0 AND seed_key IS NULL`).all();
    if (unseeded.length > 0) {
      const update = db.prepare('UPDATE foods SET seed_key = ? WHERE id = ?');
      for (const f of unseeded) {
        update.run(toSeedKey(f.name), f.id);
      }
    }
  }

  // food_logs columns
  const logCols = db.prepare("PRAGMA table_info(food_logs)").all().map(c => c.name);
  if (!logCols.includes('fiber_g')) {
    db.exec(`ALTER TABLE food_logs ADD COLUMN fiber_g REAL NOT NULL DEFAULT 0`);
    db.exec(`ALTER TABLE food_logs ADD COLUMN sugar_g REAL NOT NULL DEFAULT 0`);
  }
  if (!logCols.includes('unit_used')) {
    db.exec(`ALTER TABLE food_logs ADD COLUMN unit_used TEXT`);
  }

  // saved_meals columns
  const mealCols = db.prepare("PRAGMA table_info(saved_meals)").all().map(c => c.name);
  if (!mealCols.includes('total_fiber_g')) {
    db.exec(`ALTER TABLE saved_meals ADD COLUMN total_fiber_g REAL NOT NULL DEFAULT 0`);
    db.exec(`ALTER TABLE saved_meals ADD COLUMN total_sugar_g REAL NOT NULL DEFAULT 0`);
  }

  // goal columns
  const goalCols = db.prepare("PRAGMA table_info(goal)").all().map(c => c.name);
  if (!goalCols.includes('current_fiber_target_g')) {
    db.exec(`ALTER TABLE goal ADD COLUMN current_fiber_target_g REAL DEFAULT 32`);
    db.exec(`ALTER TABLE goal ADD COLUMN current_sugar_limit_g REAL DEFAULT 50`);
    db.exec(`ALTER TABLE goal ADD COLUMN water_target_ml INTEGER DEFAULT 3000`);
    // Update existing rows
    db.exec(`UPDATE goal SET current_fiber_target_g = 32, current_sugar_limit_g = 50, water_target_ml = 3000 WHERE current_fiber_target_g IS NULL`);
  }

  // water_logs table
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(t => t.name);
  if (!tables.includes('water_logs')) {
    db.exec(`
      CREATE TABLE water_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL UNIQUE,
        glasses INTEGER NOT NULL DEFAULT 0
      )
    `);
  }

  // deficit_pct column for percentage-based deficit
  if (!goalCols.includes('deficit_pct')) {
    db.exec(`ALTER TABLE goal ADD COLUMN deficit_pct REAL DEFAULT 0.25`);
    db.exec(`UPDATE goal SET deficit_pct = 0.25 WHERE deficit_pct IS NULL`);
  }

  // measurement toggles
  if (!goalCols.includes('enable_chest_measurement')) {
    db.exec(`ALTER TABLE goal ADD COLUMN enable_chest_measurement INTEGER DEFAULT 0`);
    db.exec(`ALTER TABLE goal ADD COLUMN enable_hips_measurement INTEGER DEFAULT 0`);
  }

  // measurement_logs table
  if (!tables.includes('measurement_logs')) {
    db.exec(`
      CREATE TABLE measurement_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL,
        waist_cm REAL NOT NULL,
        chest_cm REAL,
        hips_cm REAL,
        logged_at TEXT DEFAULT (datetime('now'))
      )
    `);
  }

  // Backfill fiber/sugar for existing foods
  const needsBackfill = db.prepare("SELECT COUNT(*) as c FROM foods WHERE fiber_g = 0 AND sugar_g = 0 AND name = 'Dal (toor/moong, home-style)'").get();
  if (needsBackfill.c > 0) {
    backfillFiberSugar(db);
  }

  // Training tables migration
  const tablesAfter = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(t => t.name);
  if (!tablesAfter.includes('exercises')) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS exercises (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        primary_muscles TEXT NOT NULL DEFAULT '[]',
        secondary_muscles TEXT NOT NULL DEFAULT '[]',
        form_cues TEXT NOT NULL DEFAULT '[]',
        common_mistakes TEXT NOT NULL DEFAULT '[]',
        substitutes TEXT NOT NULL DEFAULT '[]',
        youtube_search_term TEXT
      );
      CREATE TABLE IF NOT EXISTS workout_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL,
        workout_type TEXT NOT NULL,
        completed INTEGER NOT NULL DEFAULT 0,
        duration_min INTEGER,
        logged_at TEXT DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS workout_sets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER NOT NULL,
        exercise_id INTEGER NOT NULL,
        set_number INTEGER NOT NULL,
        weight_kg REAL,
        reps INTEGER,
        FOREIGN KEY (session_id) REFERENCES workout_sessions(id) ON DELETE CASCADE,
        FOREIGN KEY (exercise_id) REFERENCES exercises(id)
      );
    `);
  }

  // Training config columns in goal
  const goalColsAfter = db.prepare("PRAGMA table_info(goal)").all().map(c => c.name);
  if (!goalColsAfter.includes('gym_frequency')) {
    db.exec(`ALTER TABLE goal ADD COLUMN gym_frequency INTEGER DEFAULT 3`);
    db.exec(`ALTER TABLE goal ADD COLUMN current_workout_index INTEGER DEFAULT 0`);
  }

  // rest_seconds column on exercises
  const exCols = db.prepare("PRAGMA table_info(exercises)").all().map(c => c.name);
  if (!exCols.includes('rest_seconds')) {
    db.exec(`ALTER TABLE exercises ADD COLUMN rest_seconds INTEGER`);
    // Backfill: compounds get 150s, accessories get 75s
    const compounds = [
      'Barbell Back Squat', 'Barbell Bench Press', 'Conventional Deadlift',
      'Romanian Deadlift', 'Standing Overhead Press', 'Barbell Row',
      'Leg Press', 'Bulgarian Split Squat', 'Incline Dumbbell Press',
      'Pull-Up', 'Hip Thrust', 'Dips',
    ];
    db.prepare(`UPDATE exercises SET rest_seconds = 75`).run();
    if (compounds.length > 0) {
      db.prepare(`UPDATE exercises SET rest_seconds = 150 WHERE name IN (${compounds.map(() => '?').join(',')})`)
        .run(...compounds);
    }
  }

  // workout_cardio table
  const tablesLatest = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(t => t.name);
  if (!tablesLatest.includes('workout_cardio')) {
    db.exec(`
      CREATE TABLE workout_cardio (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER NOT NULL,
        type TEXT NOT NULL,
        duration_min INTEGER NOT NULL,
        FOREIGN KEY (session_id) REFERENCES workout_sessions(id) ON DELETE CASCADE
      )
    `);
  }

  // rest_days table
  if (!tablesLatest.includes('rest_days')) {
    db.exec(`
      CREATE TABLE rest_days (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL UNIQUE
      )
    `);
  }

  // rest_day_reduction in goal
  const goalColsFinal = db.prepare("PRAGMA table_info(goal)").all().map(c => c.name);
  if (!goalColsFinal.includes('rest_day_reduction')) {
    db.exec(`ALTER TABLE goal ADD COLUMN rest_day_reduction INTEGER DEFAULT 150`);
  }

  // pair_group column on exercises for antagonist supersets
  const exColsLatest = db.prepare("PRAGMA table_info(exercises)").all().map(c => c.name);
  if (!exColsLatest.includes('pair_group')) {
    db.exec(`ALTER TABLE exercises ADD COLUMN pair_group TEXT`);
    // Backfill pair groups for compatible pairings
    const pairGroups = {
      'Cable Bicep Curl': 'biceps_triceps',
      'Dumbbell Hammer Curl': 'biceps_triceps',
      'Cable Tricep Pushdown': 'biceps_triceps',
      'Overhead Tricep Extension': 'biceps_triceps',
      'Dumbbell Lateral Raise': 'side_rear_delts',
      'Face Pull': 'side_rear_delts',
      'Rear Delt Fly': 'side_rear_delts',
      'Cable Chest Fly': 'chest_back_iso',
      'Seated Cable Row': 'chest_back_iso',
      'Leg Extension': 'quads_hams_iso',
      'Lying Leg Curl': 'quads_hams_iso',
      'Seated Leg Curl': 'quads_hams_iso',
      'Standing Calf Raise': 'calves_abs',
      'Seated Calf Raise': 'calves_abs',
      'Cable Crunch': 'calves_abs',
      'Hanging Leg Raise': 'calves_abs',
    };
    const updatePair = db.prepare('UPDATE exercises SET pair_group = ? WHERE name = ?');
    for (const [name, group] of Object.entries(pairGroups)) {
      updatePair.run(group, name);
    }
  }

  // Session mode preference
  const goalColsSession = db.prepare("PRAGMA table_info(goal)").all().map(c => c.name);
  if (!goalColsSession.includes('session_mode')) {
    db.exec(`ALTER TABLE goal ADD COLUMN session_mode TEXT DEFAULT 'full'`);
  }

  // Reward credit amount
  if (!goalColsSession.includes('reward_credit_amount')) {
    db.exec(`ALTER TABLE goal ADD COLUMN reward_credit_amount REAL DEFAULT 2000`);
  }

  // Gym equipment setup flag
  if (!goalColsSession.includes('gym_equipment_set')) {
    db.exec(`ALTER TABLE goal ADD COLUMN gym_equipment_set INTEGER DEFAULT 0`);
  }

  // Variation refresh tracking
  if (!goalColsSession.includes('template_start_date')) {
    db.exec(`ALTER TABLE goal ADD COLUMN template_start_date TEXT`);
    db.exec(`ALTER TABLE goal ADD COLUMN refresh_snoozed_until TEXT`);
    // Backfill: start date = today for existing users
    const today = new Date(Date.now() + 330 * 60000).toISOString().split('T')[0];
    db.exec(`UPDATE goal SET template_start_date = '${today}' WHERE template_start_date IS NULL`);
  }

  // food_logs: recipe_id / batch_id columns for Cook module
  const logColsFinal = db.prepare("PRAGMA table_info(food_logs)").all().map(c => c.name);
  if (!logColsFinal.includes('recipe_id')) {
    db.exec(`ALTER TABLE food_logs ADD COLUMN recipe_id INTEGER`);
    db.exec(`ALTER TABLE food_logs ADD COLUMN batch_id INTEGER`);
  }

  // workout_sets: client_uuid, created_at, backfilled for local-first sync
  const setCols = db.prepare("PRAGMA table_info(workout_sets)").all().map(c => c.name);
  if (!setCols.includes('client_uuid')) {
    db.exec(`ALTER TABLE workout_sets ADD COLUMN client_uuid TEXT`);
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_sets_client_uuid ON workout_sets(client_uuid)`);
  }
  if (!setCols.includes('created_at')) {
    db.exec(`ALTER TABLE workout_sets ADD COLUMN created_at TEXT`);
    // Backfill created_at from parent session's logged_at
    db.exec(`UPDATE workout_sets SET created_at = (SELECT logged_at FROM workout_sessions WHERE id = workout_sets.session_id) WHERE created_at IS NULL`);
  }
  if (!setCols.includes('backfilled')) {
    db.exec(`ALTER TABLE workout_sets ADD COLUMN backfilled INTEGER DEFAULT 0`);
  }

  // workout_sessions: honest completion tracking
  const sessionCols = db.prepare("PRAGMA table_info(workout_sessions)").all().map(c => c.name);
  if (!sessionCols.includes('core_exercises_planned')) {
    db.exec(`ALTER TABLE workout_sessions ADD COLUMN core_exercises_planned INTEGER`);
    db.exec(`ALTER TABLE workout_sessions ADD COLUMN core_exercises_completed INTEGER`);
    db.exec(`ALTER TABLE workout_sessions ADD COLUMN completion_ratio REAL`);
  }

  // exercises: aliases column for Pec Deck → Pec Fly Machine (Pec Deck) rename
  const exColsAlias = db.prepare("PRAGMA table_info(exercises)").all().map(c => c.name);
  if (!exColsAlias.includes('aliases')) {
    db.exec(`ALTER TABLE exercises ADD COLUMN aliases TEXT`);
  }

  // ── Migration: Pec Deck → Pec Fly Machine (Pec Deck) ──────
  // Rename the exercise so historical sets and progression attach to the same record
  const oldPecDeck = db.prepare("SELECT id FROM exercises WHERE name = 'Pec Deck'").get();
  const newPecDeck = db.prepare("SELECT id FROM exercises WHERE name = 'Pec Fly Machine (Pec Deck)'").get();
  if (oldPecDeck && !newPecDeck) {
    db.prepare("UPDATE exercises SET name = 'Pec Fly Machine (Pec Deck)', aliases = ? WHERE id = ?")
      .run(JSON.stringify(['Pec Deck']), oldPecDeck.id);
  }

  // Invalidate stale cached sessions; sessions with logged work are kept.
  dropStaleEmptySessions(db, 'templates');

  // ── Migration: Backfill core_exercises_planned/completed for historical sessions
  const { getWorkoutByType: getWt } = require('./workoutTemplates');
  const historicalSessions = db.prepare(
    "SELECT id, workout_type FROM workout_sessions WHERE completed = 1 AND core_exercises_planned IS NULL"
  ).all();
  const updateCompletion = db.prepare(
    "UPDATE workout_sessions SET core_exercises_planned = ?, core_exercises_completed = ?, completion_ratio = ? WHERE id = ?"
  );
  for (const hs of historicalSessions) {
    const tmpl = getWt(hs.workout_type);
    const coreNames = tmpl.exercises.filter(e => !e.is_bonus).map(e => e.name);
    const planned = coreNames.length;
    let completed = 0;
    for (const name of coreNames) {
      const ex = db.prepare('SELECT id FROM exercises WHERE name = ?').get(name);
      if (!ex) continue;
      const cnt = db.prepare('SELECT COUNT(*) as cnt FROM workout_sets WHERE session_id = ? AND exercise_id = ?').get(hs.id, ex.id)?.cnt || 0;
      if (cnt > 0) completed++;
    }
    updateCompletion.run(planned, completed, planned > 0 ? completed / planned : 1, hs.id);
  }

  // ── Migration: Seed barbell bench press starting weight at 30 kg
  // Only set if there's no history for this exercise
  const benchEx = db.prepare("SELECT id FROM exercises WHERE name = 'Barbell Bench Press'").get();
  if (benchEx) {
    const benchHistory = db.prepare('SELECT COUNT(*) as cnt FROM workout_sets WHERE exercise_id = ?').get(benchEx.id)?.cnt || 0;
    if (benchHistory === 0) {
      // No history — the weight pre-fill will naturally start at 30 kg from the stalled-load detector
      // Just noting the seed weight here; actual pre-fill happens server-side in load_suggestions
    }
  }

  // workout_sets: slot column — tracks which template slot a set belongs to
  const setColsSlot = db.prepare("PRAGMA table_info(workout_sets)").all().map(c => c.name);
  if (!setColsSlot.includes('slot')) {
    db.exec(`ALTER TABLE workout_sets ADD COLUMN slot INTEGER`);
  }

  // ── Migration: Backfill session_exercises for completed sessions without entries
  const sessionsNeedingSE = db.prepare(`
    SELECT ws.id, ws.workout_type FROM workout_sessions ws
    WHERE ws.completed = 1
      AND NOT EXISTS (SELECT 1 FROM session_exercises se WHERE se.session_id = ws.id)
  `).all();
  if (sessionsNeedingSE.length > 0) {
    const insertSE = db.prepare(`
      INSERT OR IGNORE INTO session_exercises (session_id, slot, planned_exercise_id, actual_exercise_id, was_swapped, is_bonus)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const sess of sessionsNeedingSE) {
      const tmplSE = getWt(sess.workout_type);
      for (const texSE of tmplSE.exercises) {
        const dbExSE = db.prepare('SELECT id FROM exercises WHERE name = ?').get(texSE.name);
        if (!dbExSE) continue;
        // Check if a different exercise was actually logged for this slot
        const loggedSets = db.prepare(
          'SELECT COUNT(*) as cnt FROM workout_sets WHERE session_id = ? AND exercise_id = ?'
        ).get(sess.id, dbExSE.id)?.cnt || 0;
        if (loggedSets > 0) {
          // Slot was done with planned exercise
          insertSE.run(sess.id, texSE.slot, dbExSE.id, dbExSE.id, 0, texSE.is_bonus ? 1 : 0);
        } else {
          // Template exercise wasn't logged — check if any other exercise filled this slot
          // by looking at exercises logged in this session that aren't in the template
          const templateIds = tmplSE.exercises.map(e => {
            const r = db.prepare('SELECT id FROM exercises WHERE name = ?').get(e.name);
            return r?.id;
          }).filter(Boolean);
          const otherEx = db.prepare(`
            SELECT DISTINCT exercise_id FROM workout_sets
            WHERE session_id = ? AND exercise_id NOT IN (${templateIds.map(() => '?').join(',')})
          `).all(sess.id, ...templateIds);
          // If there's an exercise logged that shares the same muscle group, assume it was a swap
          const plannedMuscles = db.prepare('SELECT primary_muscles FROM exercises WHERE id = ?').get(dbExSE.id);
          let actualId = dbExSE.id;
          let wasSwapped = 0;
          if (plannedMuscles && otherEx.length > 0) {
            const plannedMuscleArr = JSON.parse(plannedMuscles.primary_muscles);
            for (const oe of otherEx) {
              const oeMuscles = db.prepare('SELECT primary_muscles FROM exercises WHERE id = ?').get(oe.exercise_id);
              if (oeMuscles) {
                const oeMuscleArr = JSON.parse(oeMuscles.primary_muscles);
                if (plannedMuscleArr.some(m => oeMuscleArr.includes(m))) {
                  actualId = oe.exercise_id;
                  wasSwapped = 1;
                  break;
                }
              }
            }
          }
          insertSE.run(sess.id, texSE.slot, dbExSE.id, actualId, wasSwapped, texSE.is_bonus ? 1 : 0);
        }
      }
    }

    // Recompute core_exercises_completed using session_exercises for sessions with swaps
    const swappedSessions = db.prepare(`
      SELECT DISTINCT session_id FROM session_exercises WHERE was_swapped = 1
    `).all();
    for (const { session_id } of swappedSessions) {
      const slots = db.prepare('SELECT * FROM session_exercises WHERE session_id = ? AND is_bonus = 0').all(session_id);
      const planned = slots.length;
      let completed = 0;
      for (const slot of slots) {
        const cnt = db.prepare('SELECT COUNT(*) as cnt FROM workout_sets WHERE session_id = ? AND exercise_id = ?')
          .get(session_id, slot.actual_exercise_id)?.cnt || 0;
        if (cnt > 0) completed++;
      }
      db.prepare('UPDATE workout_sessions SET core_exercises_completed = ?, completion_ratio = ? WHERE id = ?')
        .run(completed, planned > 0 ? completed / planned : 1, session_id);
    }
  }

  // ── tdee_history table for observed TDEE tracking ─────────────
  const tablesV36 = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(t => t.name);
  if (!tablesV36.includes('tdee_history')) {
    db.exec(`
      CREATE TABLE tdee_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL,
        observed_tdee REAL,
        formula_tdee REAL NOT NULL,
        window_start TEXT,
        window_end TEXT,
        days_elapsed INTEGER,
        days_logged INTEGER,
        coverage_pct REAL,
        mean_intake REAL,
        rolling_weight_start REAL,
        rolling_weight_end REAL,
        weight_delta_kg REAL,
        energy_from_tissue REAL,
        source_used TEXT NOT NULL DEFAULT 'formula'
      )
    `);
  }

  // ── step_logs table ─────────────────────────────────────────
  if (!tablesV36.includes('step_logs')) {
    db.exec(`
      CREATE TABLE step_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL UNIQUE,
        steps INTEGER NOT NULL
      )
    `);
  }

  // ── goal columns for v36 features ──────────────────────────
  const goalColsV36 = db.prepare("PRAGMA table_info(goal)").all().map(c => c.name);
  if (!goalColsV36.includes('observed_tdee')) {
    db.exec(`ALTER TABLE goal ADD COLUMN observed_tdee REAL`);
    db.exec(`ALTER TABLE goal ADD COLUMN tdee_source TEXT DEFAULT 'formula'`);
    db.exec(`ALTER TABLE goal ADD COLUMN last_tdee_compute_date TEXT`);
  }
  if (!goalColsV36.includes('maintenance_start')) {
    db.exec(`ALTER TABLE goal ADD COLUMN maintenance_start TEXT`);
    db.exec(`ALTER TABLE goal ADD COLUMN maintenance_end TEXT`);
  }
  if (!goalColsV36.includes('goal_date')) {
    db.exec(`ALTER TABLE goal ADD COLUMN goal_date TEXT`);
  }
  if (!goalColsV36.includes('waist_goal_cm')) {
    db.exec(`ALTER TABLE goal ADD COLUMN waist_goal_cm REAL`);
  }
  if (!goalColsV36.includes('step_target_weekday')) {
    db.exec(`ALTER TABLE goal ADD COLUMN step_target_weekday INTEGER DEFAULT 12000`);
    db.exec(`ALTER TABLE goal ADD COLUMN step_target_weekend INTEGER DEFAULT 10000`);
  }

  // ── Migration: Seed "Breakfast — split eggs" saved meal variant ──
  const splitEggsExists = db.prepare("SELECT id FROM saved_meals WHERE name = 'Breakfast — split eggs'").get();
  if (!splitEggsExists) {
    const getFood = db.prepare('SELECT id, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g FROM foods WHERE name = ?');
    const splitComponents = [
      { name: 'Oats', qty: 1 },
      { name: 'Honey', qty: 1 },
      { name: 'Chia seeds', qty: 1 },
      { name: 'Greek yogurt (plain)', qty: 2 },
      { name: 'Whey protein powder', qty: 1 },
      { name: 'Almond milk (unsweetened)', qty: 1 },
      { name: 'Blueberries', qty: 1 },
      { name: 'Boiled eggs', qty: 1 },       // 1 whole egg instead of 2
      { name: 'Egg whites', qty: 1 },         // 3 whites (100g serving)
    ];
    let tc = 0, tp = 0, tca = 0, tf = 0, tfi = 0, ts = 0;
    const items = [];
    let allFound = true;
    for (const comp of splitComponents) {
      const food = getFood.get(comp.name);
      if (!food) { allFound = false; break; }
      tc += food.calories * comp.qty;
      tp += food.protein_g * comp.qty;
      tca += food.carbs_g * comp.qty;
      tf += food.fat_g * comp.qty;
      tfi += food.fiber_g * comp.qty;
      ts += food.sugar_g * comp.qty;
      items.push({ food_id: food.id, quantity: comp.qty });
    }
    if (allFound && items.length > 0) {
      db.prepare(`
        INSERT INTO saved_meals (name, items, total_calories, total_protein_g, total_carbs_g, total_fat_g, total_fiber_g, total_sugar_g)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run('Breakfast — split eggs', JSON.stringify(items),
        Math.round(tc), Math.round(tp * 10) / 10, Math.round(tca * 10) / 10,
        Math.round(tf * 10) / 10, Math.round(tfi * 10) / 10, Math.round(ts * 10) / 10);
    }
  }

  // ── Migration: Rename flour tortilla to distinguish from whole wheat ──
  const oldTortilla = db.prepare("SELECT id FROM foods WHERE name = 'Flour tortilla (plain, medium)'").get();
  if (oldTortilla) {
    db.prepare("UPDATE foods SET name = 'Tortilla (plain flour, medium)', seed_key = 'tortilla_plain_flour_medium' WHERE id = ?")
      .run(oldTortilla.id);
  }

  // ── Migration: Add teaspoon unit to all oils if missing ──────────
  const oilNames = ['Olive oil', 'Ghee', 'Refined/vegetable oil', 'Butter'];
  for (const oilName of oilNames) {
    const oil = db.prepare('SELECT id, units, default_unit FROM foods WHERE name = ?').get(oilName);
    if (oil && oil.units) {
      const units = JSON.parse(oil.units);
      const hasTsp = units.some(u => u.unit.includes('tsp'));
      if (!hasTsp) {
        units.unshift({ unit: '1 tsp', multiplier: 1 });
        units.push({ unit: '1 tbsp', multiplier: 3 });
        db.prepare('UPDATE foods SET units = ? WHERE id = ?').run(JSON.stringify(units), oil.id);
      }
    }
    // Set olive oil default to teaspoon
    if (oilName === 'Olive oil' && oil) {
      db.prepare("UPDATE foods SET default_unit = '1 tsp' WHERE id = ? AND (default_unit IS NULL OR default_unit != '1 tsp')").run(oil.id);
    }
  }

  // ── v37: Unique constraint on reward_bank_ledger(week_start) for weekly_credit
  // Prevents double-crediting if reconciliation runs twice
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_weekly_credit_week
    ON reward_bank_ledger(week_start) WHERE kind = 'weekly_credit'`);

  // ── v38: load_type column on exercises (resistance vs assistance)
  const exColsV38 = db.prepare("PRAGMA table_info(exercises)").all().map(c => c.name);
  if (!exColsV38.includes('load_type')) {
    db.exec(`ALTER TABLE exercises ADD COLUMN load_type TEXT NOT NULL DEFAULT 'resistance'`);
    // Mark counterweight machines as assistance
    db.prepare("UPDATE exercises SET load_type = 'assistance' WHERE name = 'Assisted Pull-Up Machine'").run();
    db.prepare("UPDATE exercises SET load_type = 'assistance' WHERE name = 'Assisted Dip Machine'").run();
  }

  // ── v38: effective_load_kg on workout_sets for assistance exercises
  const setColsV38 = db.prepare("PRAGMA table_info(workout_sets)").all().map(c => c.name);
  if (!setColsV38.includes('effective_load_kg')) {
    db.exec(`ALTER TABLE workout_sets ADD COLUMN effective_load_kg REAL`);
    // Backfill effective_load_kg for historical assistance exercise sets
    // effective_load = bodyweight_at_time − assist_weight
    const assistExercises = db.prepare("SELECT id FROM exercises WHERE load_type = 'assistance'").all();
    for (const ex of assistExercises) {
      const sets = db.prepare(`
        SELECT wset.id, wset.weight_kg, ws.date
        FROM workout_sets wset
        JOIN workout_sessions ws ON ws.id = wset.session_id
        WHERE wset.exercise_id = ? AND wset.weight_kg IS NOT NULL
      `).all(ex.id);
      const updateEL = db.prepare('UPDATE workout_sets SET effective_load_kg = ? WHERE id = ?');
      for (const s of sets) {
        // Use closest weight log on or before the set's date
        const bw = db.prepare('SELECT weight_kg FROM weight_logs WHERE date <= ? ORDER BY date DESC LIMIT 1').get(s.date);
        if (bw) {
          const eff = Math.round((bw.weight_kg - s.weight_kg) * 10) / 10;
          updateEL.run(eff, s.id);
        }
      }
    }
  }

  // ── v38: Seed lat pulldown working weight at 59 kg ─────────
  // User performed 59×9 on 9 Oct (successful set in target range) but
  // dropped back to 52 and stayed there. Seed the override so next
  // session pre-fills at 59 kg.
  const exColsOverride = db.prepare("PRAGMA table_info(exercises)").all().map(c => c.name);
  if (!exColsOverride.includes('next_weight_kg')) {
    db.exec(`ALTER TABLE exercises ADD COLUMN next_weight_kg REAL`);
    db.prepare("UPDATE exercises SET next_weight_kg = 59 WHERE name = 'Lat Pulldown'").run();
  }

  // ── v38: Invalidate cached active sessions → re-materialise from new templates
  dropStaleEmptySessions(db, 'v38 migration');

  // ── v39: pending TDEE change columns on goal ──────────────
  const goalColsV39 = db.prepare("PRAGMA table_info(goal)").all().map(c => c.name);
  if (!goalColsV39.includes('pending_calorie_target')) {
    db.exec(`ALTER TABLE goal ADD COLUMN pending_calorie_target REAL`);
    db.exec(`ALTER TABLE goal ADD COLUMN pending_tdee REAL`);
  }

  // ── v39: Reset deficit to 21% so target stays ~1,950 ──────
  // One-time migration: only fires if deficit is still at the old 25% default
  const currentGoalV39 = db.prepare('SELECT deficit_pct FROM goal WHERE id = 1').get();
  if (currentGoalV39 && Math.abs(currentGoalV39.deficit_pct - 0.25) < 0.001) {
    db.prepare('UPDATE goal SET deficit_pct = 0.21 WHERE id = 1').run();
  }

  // ── v39: quick_add flag on food_logs ──────────────────────
  const logColsV39 = db.prepare("PRAGMA table_info(food_logs)").all().map(c => c.name);
  if (!logColsV39.includes('quick_add')) {
    db.exec(`ALTER TABLE food_logs ADD COLUMN quick_add INTEGER DEFAULT 0`);
  }

  // ── v41: Expand tdee_history with full audit columns ──────
  const tdeeCols = db.prepare("PRAGMA table_info(tdee_history)").all().map(c => c.name);
  if (tdeeCols.length > 0 && !tdeeCols.includes('window_start')) {
    db.exec(`ALTER TABLE tdee_history ADD COLUMN window_start TEXT`);
    db.exec(`ALTER TABLE tdee_history ADD COLUMN window_end TEXT`);
    db.exec(`ALTER TABLE tdee_history ADD COLUMN days_elapsed INTEGER`);
    db.exec(`ALTER TABLE tdee_history ADD COLUMN days_logged INTEGER`);
    db.exec(`ALTER TABLE tdee_history ADD COLUMN weight_delta_kg REAL`);
    db.exec(`ALTER TABLE tdee_history ADD COLUMN energy_from_tissue REAL`);
  }
  // Rename source → source_used if old column exists
  if (tdeeCols.length > 0 && tdeeCols.includes('source') && !tdeeCols.includes('source_used')) {
    db.exec(`ALTER TABLE tdee_history RENAME COLUMN source TO source_used`);
  }
  // Rename window_days → days_elapsed if old column exists
  if (tdeeCols.length > 0 && tdeeCols.includes('window_days') && !tdeeCols.includes('days_elapsed')) {
    // SQLite ALTER RENAME COLUMN available since 3.25.0
    db.exec(`ALTER TABLE tdee_history RENAME COLUMN window_days TO days_elapsed`);
  }

  // ── v41: Clamp stored deficit to 25% cap ──────────────────
  const goalV41 = db.prepare('SELECT deficit_pct FROM goal WHERE id = 1').get();
  if (goalV41 && goalV41.deficit_pct > 0.25) {
    db.prepare('UPDATE goal SET deficit_pct = 0.21 WHERE id = 1').run();
  }

  // ── v41: goal_date → 2026-12-31 ──────────────────────────
  const goalDateV41 = db.prepare('SELECT goal_date FROM goal WHERE id = 1').get();
  if (goalDateV41 && goalDateV41.goal_date === '2026-12-20') {
    db.prepare("UPDATE goal SET goal_date = '2026-12-31' WHERE id = 1").run();
  }

  // ── v41: Force TDEE recompute (sign fix in observedTDEE) ──
  // Clear last_tdee_compute_date so weeklyTDEERecompute runs on next request
  db.prepare("UPDATE goal SET last_tdee_compute_date = NULL, observed_tdee = NULL WHERE id = 1").run();

  // ── v42: weight_estimated flag on recipe_batches ───────────
  const batchCols = db.prepare("PRAGMA table_info(recipe_batches)").all().map(c => c.name);
  if (!batchCols.includes('weight_estimated')) {
    db.exec(`ALTER TABLE recipe_batches ADD COLUMN weight_estimated INTEGER DEFAULT 0`);
  }

  // ── v42: Fix transposed waist entry 86.5 → 96.5 ──────────
  const waistBadRows = db.prepare("SELECT id, date FROM measurement_logs WHERE waist_cm = 86.5").all();
  if (waistBadRows.length === 1) {
    db.prepare("UPDATE measurement_logs SET waist_cm = 96.5 WHERE id = ?").run(waistBadRows[0].id);
    console.log(`[v42 migration] Fixed waist 86.5 → 96.5 on date ${waistBadRows[0].date} (id=${waistBadRows[0].id})`);
  } else if (waistBadRows.length > 1) {
    console.log(`[v42 migration] Multiple waist rows at 86.5 — not auto-fixing. Dates: ${waistBadRows.map(r => r.date).join(', ')}`);
  }

  // ── v43: load_entry and bar_included on exercises ──────────
  const exColsV43 = db.prepare("PRAGMA table_info(exercises)").all().map(c => c.name);
  if (!exColsV43.includes('load_entry')) {
    db.exec(`ALTER TABLE exercises ADD COLUMN load_entry TEXT NOT NULL DEFAULT 'total'`);
    db.exec(`ALTER TABLE exercises ADD COLUMN bar_included INTEGER NOT NULL DEFAULT 1`);
    db.exec(`ALTER TABLE exercises ADD COLUMN bar_weight_kg REAL`);
    // Mark Smith machines as per_side, bar not included
    db.prepare("UPDATE exercises SET load_entry = 'per_side', bar_included = 0 WHERE name LIKE 'Smith Machine%'").run();
  }

  // ── v43: smith_bar_weight_kg + knee block columns on goal ──
  const goalColsV43 = db.prepare("PRAGMA table_info(goal)").all().map(c => c.name);
  if (!goalColsV43.includes('smith_bar_weight_kg')) {
    db.exec(`ALTER TABLE goal ADD COLUMN smith_bar_weight_kg REAL`);
    db.exec(`ALTER TABLE goal ADD COLUMN load_entry_confirmed INTEGER DEFAULT 0`);
    db.exec(`ALTER TABLE goal ADD COLUMN knee_block_active INTEGER DEFAULT 0`);
    db.exec(`ALTER TABLE goal ADD COLUMN knee_block_start_date TEXT`);
    db.exec(`ALTER TABLE goal ADD COLUMN knee_block_pre_state TEXT`);
    db.exec(`ALTER TABLE goal ADD COLUMN knee_block_snoozed_until TEXT`);
  }

  // ── v43: Backfill effective_load_kg for per-side exercises (one-time) ──
  if (!exColsV43.includes('load_entry')) {
    // Runs inside the migration guard — only on first upgrade
    const perSideExs = db.prepare("SELECT id, bar_weight_kg FROM exercises WHERE load_entry = 'per_side'").all();
    for (const ex of perSideExs) {
      const barW = ex.bar_weight_kg || 0;
      db.prepare(
        'UPDATE workout_sets SET effective_load_kg = ROUND(weight_kg * 2 + ?, 1) WHERE exercise_id = ? AND weight_kg IS NOT NULL AND effective_load_kg IS NULL'
      ).run(barW, ex.id);
    }
    // For total-load non-assistance exercises: effective = weight_kg
    db.prepare(`UPDATE workout_sets SET effective_load_kg = weight_kg
      WHERE effective_load_kg IS NULL AND weight_kg IS NOT NULL
      AND exercise_id IN (SELECT id FROM exercises WHERE load_entry = 'total' AND (load_type IS NULL OR load_type = 'resistance'))`).run();
  }

  // ── v43: Invalidate cached active sessions → re-materialise from new templates
  dropStaleEmptySessions(db, 'v43 migration');

  // ── v44: Clean up orphaned sessions ───────────────────────
  // Any session with completed = 0, no logged sets, and a completed session
  // of the same type on the same date is a double-materialization orphan.
  const orphans = db.prepare(`
    SELECT ws.id, ws.date, ws.workout_type FROM workout_sessions ws
    WHERE ws.completed = 0
      AND (SELECT COUNT(*) FROM workout_sets WHERE session_id = ws.id) = 0
      AND EXISTS (
        SELECT 1 FROM workout_sessions ws2
        WHERE ws2.completed = 1
          AND ws2.date = ws.date
          AND ws2.workout_type = ws.workout_type
          AND ws2.id != ws.id
      )
  `).all();
  if (orphans.length > 0) {
    const delOrphan = db.prepare('DELETE FROM workout_sessions WHERE id = ?');
    for (const o of orphans) {
      delOrphan.run(o.id);
      console.log(`[v44 migration] Deleted orphan session id=${o.id} (${o.workout_type} on ${o.date}, completed=0, no sets)`);
    }
  }

  // ── v45: portion_mode on recipes ──────────────────────────
  const recipeCols = db.prepare("PRAGMA table_info(recipes)").all().map(c => c.name);
  if (!recipeCols.includes('portion_mode')) {
    db.exec(`ALTER TABLE recipes ADD COLUMN portion_mode TEXT NOT NULL DEFAULT 'grams'`);
    console.log('[v45 migration] Added portion_mode column to recipes');
  }

  // ── v47: TDEE source preference + tdee_history columns ──────
  const goalColsV47 = db.prepare("PRAGMA table_info(goal)").all().map(c => c.name);
  if (!goalColsV47.includes('tdee_source_preference')) {
    db.exec(`ALTER TABLE goal ADD COLUMN tdee_source_preference TEXT DEFAULT 'auto'`);
    console.log('[v47 migration] Added tdee_source_preference to goal');
  }

  const tdeeHistCols = db.prepare("PRAGMA table_info(tdee_history)").all().map(c => c.name);
  if (!tdeeHistCols.includes('was_clamped')) {
    db.exec(`ALTER TABLE tdee_history ADD COLUMN was_clamped INTEGER DEFAULT 0`);
    db.exec(`ALTER TABLE tdee_history ADD COLUMN raw_observed REAL`);
    console.log('[v47 migration] Added was_clamped, raw_observed to tdee_history');
  }

  // ── v49: dedupe tdee_history, exit knee block, re-materialise ──
  // 1) tdee_history had duplicate rows for 7, 13 and 14 Nov because
  //    /api/dashboard and /api/goal both call weeklyTDEERecompute and the
  //    client loads them in parallel. Collapse the duplicates and add the
  //    UNIQUE index that makes a repeat impossible.
  try {
    const dupes = db.prepare(
      'SELECT COUNT(*) AS n FROM tdee_history WHERE id NOT IN (SELECT MIN(id) FROM tdee_history GROUP BY date)'
    ).get();
    if (dupes && dupes.n > 0) {
      db.prepare(
        'DELETE FROM tdee_history WHERE id NOT IN (SELECT MIN(id) FROM tdee_history GROUP BY date)'
      ).run();
      console.log(`[v49 migration] Removed ${dupes.n} duplicate tdee_history row(s)`);
    }
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_tdee_history_date ON tdee_history(date)');
  } catch (e) {
    console.error('[v49 migration] tdee_history dedupe failed:', e.message);
  }

  // 2) The knee block is superseded: the main rotation is now knee-aware
  //    (Bulgarian split squat as a pain-guided quad slot, leg extension in the
  //    optional bonus). Turn the block off so the user is on the new rotation,
  //    and clear its state. The toggle remains for a future flare-up.
  try {
    const kb = db.prepare('SELECT knee_block_active FROM goal WHERE id = 1').get();
    if (kb && kb.knee_block_active) {
      db.prepare(
        "UPDATE goal SET knee_block_active = 0, knee_block_start_date = NULL, knee_block_pre_state = NULL, knee_block_snoozed_until = NULL WHERE id = 1"
      ).run();
      console.log('[v49 migration] Knee block exited — new rotation is knee-aware');
    }
  } catch (e) {
    console.error('[v49 migration] knee block exit failed:', e.message);
  }

  // 3) Drop any incomplete session so the next one materialises from the new
  //    templates rather than serving a cached pre-v49 workout.
  dropStaleEmptySessions(db, 'v49 migration');

  // ── v50: Apple Health imports ───────────────────────────────
  // Deliberately NOT workout_sessions. That table drives the lifting rotation —
  // its workout_type decides what getNextWorkoutType() serves tomorrow, so a
  // swim or a walk landing in it would corrupt the programme. Imported activity
  // is a separate record with no influence on training or on TDEE.
  //
  // apple_id is the HealthKit UUID, so re-running the sync over a day already
  // imported is a no-op rather than a duplicate.
  db.exec(`
    CREATE TABLE IF NOT EXISTS health_workouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      apple_id TEXT UNIQUE,
      date TEXT NOT NULL,
      type TEXT,
      started_at TEXT,
      duration_min REAL,
      active_kcal REAL,
      distance_km REAL,
      source TEXT DEFAULT 'apple_health',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_health_workouts_date ON health_workouts(date);
  `);

  // Seed exercises
  seedExercises(db);

  // Seed recipes
  seedRecipes(db);
}

function backfillFiberSugar(db) {
  // Map of food name -> [fiber_g, sugar_g] based on standard nutrition data
  const fiberSugarMap = {
    'Steamed rice': [0.6, 0],
    'Roti (whole wheat, plain)': [2.5, 0.5],
    'Dal (toor/moong, home-style)': [7, 2],
    'Chicken curry (home-style)': [1, 2],
    'Grilled/tandoori chicken breast': [0, 0],
    'Chicken tikka': [0, 1],
    'Prawn curry (home-style)': [1, 2],
    'Grilled/sauteed prawns (plain)': [0, 0],
    'Prawn masala/fry': [0.5, 1],
    'Flour tortilla (plain, medium)': [1.5, 1],
    'Chicken burrito/wrap': [3, 3],
    'Chicken tortilla tacos': [2.5, 2],
    'Curd/yogurt (plain)': [0, 8],
    'Boiled eggs': [0, 0.5],
    'Plain omelette (2 eggs)': [0, 0.5],
    'Rajma curry': [11, 3],
    'Chole (chickpea curry)': [12, 5],
    'Paneer curry': [1, 3],
    'Egg curry (2 eggs)': [1, 2],
    'Mixed vegetable sabzi': [4, 4],
    'Bhindi masala': [3.5, 3],
    'Palak paneer': [3, 2],
    'Sambar': [5, 3],
    'Rasam': [1, 2],
    'Aloo sabzi (dry)': [3, 2],
    'Khichdi': [4, 1],
    'Poha': [2, 2],
    'Upma': [2, 1],
    'Idli': [1, 0.5],
    'Dosa (plain)': [1, 0.5],
    'Masala dosa': [2, 1],
    'Paratha (plain)': [1.5, 0.5],
    'Aloo paratha': [2, 1],
    'Butter chicken': [1, 4],
    'Biryani (chicken)': [2, 3],
    'Biryani (veg)': [3, 3],
    'Pav bhaji': [4, 5],
    'Samosa': [2, 2],
    'Vada pav': [2, 3],
    'Pani puri': [1.5, 3],
    'Masala chai (with sugar)': [0, 10],
    'Filter coffee (with sugar)': [0, 8],
    'Chicken shawarma roll': [2, 3],
    'Margherita pizza': [1.5, 3],
    'Veg fried rice': [2, 2],
    'Chicken fried rice': [1.5, 2],
    'Gulab jamun': [0.3, 18],
    'Jalebi': [0, 30],
    'Ice cream (regular scoop)': [0.5, 16],
    'Banana': [3.1, 14],
    'Almonds': [1.5, 0.5],
    'Peanuts (roasted)': [2.5, 1],
    'Protein shake (whey, water)': [0, 1],
    'Greek yogurt (plain)': [0, 4],
    'Digestive biscuits': [0.5, 5],
    'Namkeen mixture': [1, 1.5],
    'Dark chocolate (70%+)': [2, 5],
    'Oats': [4, 1],
    'Honey': [0, 17],
    'Chia seeds': [5, 0],
    'Almond milk (unsweetened)': [0.5, 0],
    'Blueberries': [1.8, 7],
    'Whey protein powder': [0, 1],
  };

  const update = db.prepare('UPDATE foods SET fiber_g = ?, sugar_g = ? WHERE name = ?');
  const tx = db.transaction(() => {
    for (const [name, [fiber, sugar]] of Object.entries(fiberSugarMap)) {
      update.run(fiber, sugar, name);
    }
  });
  tx();
}

module.exports = { getDB, initDB, dropStaleEmptySessions };
