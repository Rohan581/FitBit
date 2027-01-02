// Goals module. The plan is one JSON document; numbers the app already knows
// (weight, waist, spend, funds, runs) are read live instead of being typed twice.
const express = require('express');
const router = express.Router();
const { getDB } = require('../db/database');
const { todayIST } = require('../dateUtils');
const { getSettings, monthFigures } = require('./money');

const DAY = 86400000;
const ts = d => Date.parse(d + 'T00:00:00Z');
const addDays = (d, n) => new Date(ts(d) + n * DAY).toISOString().slice(0, 10);
const round = (n, p = 100) => Math.round(n * p) / p;

function row(db) { return db.prepare('SELECT plan, rev FROM year_plan WHERE id = 1').get(); }

// One point per seven days: the mean of that day and the six before it. Daily
// weight is too noisy to judge a goal on. Counted back from the latest log.
function weekly(rows) {
  const out = [];
  if (!rows.length) return out;
  let end = rows[rows.length - 1].d;
  while (end >= rows[0].d) {
    const start = addDays(end, -6);
    const win = rows.filter(r => r.d >= start && r.d <= end);
    if (win.length) out.unshift({ d: win[win.length - 1].d, v: round(win.reduce((a, r) => a + r.v, 0) / win.length, 10) });
    end = addDays(end, -7);
  }
  return out;
}

// Running balance of a fund: opening balance, then every movement seen after it.
// Same figures as the Money savings tab.
function fundSeries(db, s, fund, since) {
  const asOf = s.balances_as_of || '0000-00-00';
  const moves = db.prepare(`SELECT date d, SUM(CASE WHEN type = 'saved' THEN amount ELSE -amount END) v FROM money_tx
    WHERE fund = ? AND date > ? AND (type = 'saved' OR (? = 'trip' AND type = 'transfer' AND direction = 'in'))
    GROUP BY date ORDER BY date`).all(fund, asOf, fund);
  let bal = s[`${fund}_opening`] || 0;
  const all = s.balances_as_of ? [{ d: s.balances_as_of, v: round(bal) }] : [];
  for (const m of moves) { bal += m.v; all.push({ d: m.d, v: round(Math.max(0, bal)) }); }
  // A balance holds until the next movement, so the newest one is true today.
  if (all.length) all.push({ d: todayIST(), v: all[all.length - 1].v });
  const byDay = new Map(all.map(e => [e.d, e]));
  return [...byDay.values()].filter(e => e.d >= since);
}

function autoSeries(db, year) {
  const since = addDays(`${year}-01-01`, -35);
  const end = `${year}-12-31`;
  const today = todayIST();
  const s = getSettings(db);
  const q = (sql, ...a) => db.prepare(sql).all(...a);
  const spend = [];
  for (let m = 1; m <= 12; m++) {
    const key = `${year}-${String(m).padStart(2, '0')}`;
    if (key > today.slice(0, 7)) break;
    const f = monthFigures(db, key, s);
    if (f.hasData) spend.push({ d: key, v: round((s.rent || 0) + f.variable) });
  }
  return {
    weight: weekly(q('SELECT date d, weight_kg v FROM weight_logs WHERE date >= ? AND date <= ? ORDER BY date', since, end)),
    waist: weekly(q('SELECT date d, waist_cm v FROM measurement_logs WHERE waist_cm IS NOT NULL AND date >= ? AND date <= ? ORDER BY date', since, end)),
    run: q(`SELECT date d, MAX(distance_km) v FROM health_workouts WHERE distance_km > 0 AND LOWER(type) LIKE '%run%' AND date >= ? AND date <= ? GROUP BY date ORDER BY date`, since, end),
    spend,
    emergency: fundSeries(db, s, 'emergency', since),
    trip: fundSeries(db, s, 'trip', since),
  };
}

function payload(db) {
  const r = row(db);
  const plan = r ? JSON.parse(r.plan) : null;
  const s = getSettings(db);
  const year = plan ? plan.year : Number(todayIST().slice(0, 4));
  return {
    plan, rev: r ? r.rev : 0, today: todayIST(), auto: autoSeries(db, year),
    money: { salary: s.salary || 0, cap: s.cap || 0 },
  };
}

const isDay = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
const isNum = v => typeof v === 'number' && Number.isFinite(v);
// The client does arithmetic on these fields, so a bad one would break every page.
function problem(p) {
  if (!p || p.version !== 1 || !Number.isInteger(p.year) || p.year < 2020 || p.year > 2100) return 'This is not a goals plan file.';
  for (const k of ['goals', 'checkins', 'actions', 'changes']) if (!Array.isArray(p[k])) return `The plan is missing its ${k} list.`;
  if (!p.money || typeof p.money !== 'object') return 'The plan is missing its money section.';
  for (const g of p.goals) {
    if (!g || !g.id || !g.title || !Array.isArray(g.metrics) || !Array.isArray(g.milestones)) return 'A goal in this plan is incomplete.';
    for (const m of g.metrics) {
      if (!m.id || !m.label || !['line', 'count', 'cap'].includes(m.kind) || !isNum(m.start) || !isNum(m.target) || !isDay(m.from) || !isDay(m.by) || !Array.isArray(m.log)) return `"${g.title}" has a number that is incomplete.`;
      if (m.kind === 'cap' && !isNum(m.limit)) return `"${g.title}" needs a monthly limit.`;
      if (m.from >= m.by) return `In "${g.title}", ${m.label} must end after it starts.`;
    }
    for (const x of g.milestones) if (!x.id || !x.text || !isDay(x.due)) return `A step in "${g.title}" needs a date.`;
  }
  return null;
}

router.get('/', (req, res) => res.json(payload(getDB())));

router.put('/', (req, res) => {
  const db = getDB();
  const { plan, rev } = req.body || {};
  const bad = problem(plan);
  if (bad) return res.status(400).json({ error: bad });
  const cur = row(db);
  // rev stops an old tab from overwriting a newer save made on another device.
  if ((cur ? cur.rev : 0) !== rev) return res.status(409).json({ error: 'This plan was changed on another device. The latest version is loaded now.' });
  db.prepare(`INSERT INTO year_plan (id, plan, rev) VALUES (1, ?, 1)
    ON CONFLICT(id) DO UPDATE SET plan = excluded.plan, rev = rev + 1, updated_at = datetime('now')`).run(JSON.stringify(plan));
  res.json({ rev: row(db).rev });
});

// Week id like '2027-1' when a check-in is due now (Sunday from 19:00 IST), else null.
function checkinDue(db, now = new Date()) {
  const ist = new Date(now.getTime() + 330 * 60000);
  if (ist.getUTCDay() !== 0 || ist.getUTCHours() < 19) return null;
  const r = row(db);
  if (!r) return null;
  const plan = JSON.parse(r.plan);
  const d = ist.toISOString().slice(0, 10);
  if (Number(d.slice(0, 4)) !== plan.year) return null;
  const week = Math.min(52, Math.floor((ts(d) - ts(`${plan.year}-01-01`)) / DAY / 7) + 1);
  return plan.checkins.some(c => c.week === week) ? null : `${plan.year}-${week}`;
}

module.exports = router;
Object.assign(module.exports, { checkinDue, problem, autoSeries, weekly });
