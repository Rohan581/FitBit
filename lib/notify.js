// Notification engine for the whole app.
//
// Every alert is one entry in RULES. A rule looks at the data and returns what is
// worth saying, each with a `ref` naming the occasion. (rule, ref) is unique in the
// notifications table, so an alert can never repeat for the same occasion however
// often the engine runs, restarts or overlaps.
//
// Everything lands in the in-app list. Push is only the tap on the shoulder, and is
// held back by quiet hours, a daily limit, and bundling: alerts found in the same run
// go out as a single push.
const webpush = require('web-push');
const { getDB } = require('../db/database');
const { getMondayIST } = require('../dateUtils');
const { authEnabled } = require('../auth');

const DAY = 86400000;
const ts = d => Date.parse(d + 'T00:00:00Z');
const addDays = (d, n) => new Date(ts(d) + n * DAY).toISOString().slice(0, 10);
const gapDays = (a, b) => Math.round((ts(b) - ts(a)) / DAY);
const inr = n => '₹' + Math.round(Math.abs(n)).toLocaleString('en-IN');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const weekday = d => new Date(ts(d)).getUTCDay();

const plan = db => { const r = db.prepare('SELECT plan FROM year_plan WHERE id = 1').get(); return r ? JSON.parse(r.plan) : null; };
const lastDate = (db, sql) => (db.prepare(sql).get() || {}).d || null;

// `at`: earliest time of day (IST) to say it. `must`: he chose the moment, so the daily
// limit does not apply. `safe`: lock-screen wording when amounts are hidden.
const RULES = [
  {
    key: 'food', area: 'Fitness', label: 'Food not logged', help: 'Once a day, if nothing is logged by this time.', must: true, timed: '21:00',
    find({ db, today }) {
      if (db.prepare('SELECT 1 FROM food_logs WHERE date = ? LIMIT 1').get(today)) return [];
      return [{ ref: today, title: 'Nothing logged today', body: 'A rough entry now beats a gap tomorrow.', url: '/food' }];
    },
  },
  {
    key: 'weigh_in', area: 'Fitness', label: 'Time to weigh in', help: 'After three days without a weight.', at: '08:00',
    find({ db, today }) {
      const last = lastDate(db, 'SELECT MAX(date) d FROM weight_logs');
      const gap = last ? gapDays(last, today) : 0;
      // Three nudges, then silence: after that it is a choice, not a slip.
      if (gap < 3 || gap > 11) return [];
      return [{ ref: `${last}:${Math.floor(gap / 3)}`, title: 'Weigh in this morning', body: `Your last weight was ${gap} days ago. The weekly average needs fresh numbers.`, url: '/' }];
    },
  },
  {
    key: 'waist', area: 'Fitness', label: 'Time to measure your waist', help: 'After a week without one.', at: '08:00',
    find({ db, today }) {
      const last = lastDate(db, 'SELECT MAX(date) d FROM measurement_logs WHERE waist_cm IS NOT NULL');
      const gap = last ? gapDays(last, today) : 0;
      if (gap < 7 || gap > 27) return [];
      return [{ ref: `${last}:${Math.floor(gap / 7)}`, title: 'Measure your waist', body: `It has been ${gap} days. Waist shows fat loss even when the scale is flat.`, url: '/' }];
    },
  },
  {
    key: 'gym', area: 'Fitness', label: 'Gym week slipping', help: 'Once a week, when the sessions left fill every day left.', at: '16:00',
    find({ db, today }) {
      const goal = db.prepare('SELECT gym_frequency f FROM goal WHERE id = 1').get();
      const week = getMondayIST(today);
      const days = db.prepare('SELECT DISTINCT date FROM workout_sessions WHERE completed = 1 AND date >= ? AND date <= ?').all(week, today).map(r => r.date);
      if (!goal || !goal.f || days.includes(today) || db.prepare('SELECT 1 FROM rest_days WHERE date = ?').get(today)) return [];
      const left = goal.f - days.length;
      const daysLeft = 7 - gapDays(week, today);
      if (left <= 0 || left < daysLeft) return [];
      return [{ ref: week, title: `${plural(left, 'gym session')} left this week`, body: daysLeft === 1 ? 'Today is the last day to fit one in.' : `${plural(daysLeft, 'day')} left, so today counts.`, url: '/training' }];
    },
  },
  {
    key: 'open_workout', area: 'Fitness', label: 'Workout left open', help: 'The morning after.', at: '09:00',
    find({ db, today }) {
      return db.prepare('SELECT id, date FROM workout_sessions WHERE completed = 0 AND date < ? AND date >= ?').all(today, addDays(today, -3))
        .map(s => ({ ref: String(s.id), title: 'You left a workout open', body: `${WEEKDAYS[weekday(s.date)]}'s session was never finished. Close it or discard it.`, url: '/training' }));
    },
  },
  {
    key: 'bank_credit', area: 'Fitness', label: 'Wishlist bank credit', help: 'When a full-points week pays in.', at: '09:00',
    find({ db, today }) {
      return db.prepare('SELECT id, delta FROM reward_bank_ledger WHERE delta > 0 AND week_start IS NOT NULL AND date >= ?').all(addDays(today, -4))
        .map(r => ({ ref: String(r.id), title: `${inr(r.delta)} added to your wishlist bank`, body: 'You hit your points for the week.', url: '/rewards' }));
    },
  },
  {
    key: 'leftovers', area: 'Cook', label: 'Leftovers to eat', help: 'Two to three days after you cook, if portions remain.', at: '17:30',
    find({ db, today }) {
      return db.prepare(`SELECT b.id, b.cooked_on, b.portions, r.title, (SELECT COALESCE(SUM(quantity), 0) FROM food_logs f WHERE f.batch_id = b.id) AS eaten
        FROM recipe_batches b JOIN recipes r ON r.id = b.recipe_id WHERE b.finished = 0 AND b.cooked_on >= ? AND b.cooked_on <= ?`).all(addDays(today, -3), addDays(today, -2))
        .filter(b => b.portions - b.eaten >= 0.5)
        .map(b => ({ ref: String(b.id), title: `${b.title} is still in the fridge`, body: `You cooked it on ${WEEKDAYS[weekday(b.cooked_on)]}. Eat it tonight, freeze it, or mark it finished.`, url: '/cook/cooked' }));
    },
  },
  {
    key: 'budget', area: 'Money', label: 'Monthly cap', help: 'At 80% of your cap, and again if you pass it.',
    find({ db, today, money }) {
      const s = money.getSettings(db);
      const month = today.slice(0, 7);
      if (!(s.cap > 0)) return [];
      const f = money.monthFigures(db, month, s);
      if (!f.hasData) return [];
      const spent = (s.rent || 0) + f.variable;
      const left = f.days - Number(today.slice(8)) + 1;
      if (spent >= s.cap) return [{ ref: `${month}:over`, title: 'You passed your monthly cap', body: `${inr(spent)} spent against ${inr(s.cap)}, with ${plural(left, 'day')} to go.`, safe: `There are ${plural(left, 'day')} left this month.`, url: '/money' }];
      // Near the end of the month 80% is simply on track.
      if (spent >= s.cap * 0.8 && left > f.days * 0.2) return [{ ref: `${month}:80`, title: '80% of your cap is gone', body: `${inr(s.cap - spent)} left for ${plural(left, 'day')}, about ${inr((s.cap - spent) / left)} a day.`, safe: `There are ${plural(left, 'day')} left this month.`, url: '/money' }];
      return [];
    },
  },
  {
    key: 'large_payment', area: 'Money', label: 'Large payment', help: 'Soon after the bank email arrives.',
    find({ db, today, settings }) {
      return db.prepare("SELECT id, payee, amount FROM money_tx WHERE type = 'spend' AND amount >= ? AND date >= ?").all(settings.large_amount, addDays(today, -1))
        .map(t => ({ ref: String(t.id), title: 'Large payment', body: `${inr(t.amount)} to ${t.payee}. If this was not you, call your bank.`, safe: 'A large payment went through. Tap to check it was you.', url: '/money/activity' }));
    },
  },
  {
    key: 'renewal', area: 'Money', label: 'Subscription renewing', help: 'The day before an automatic charge.', at: '10:00',
    find({ db, today, money }) {
      const tomorrow = addDays(today, 1);
      return money.findSubscriptions(db, today).filter(s => s.automatic && s.next_date === tomorrow)
        .map(s => ({ ref: `${s.payee}:${tomorrow}`, title: `${s.payee} renews around tomorrow`, body: `About ${inr(s.amount)}. Cancel today if you no longer use it.`, safe: 'Cancel today if you no longer use it.', url: '/money/recurring' }));
    },
  },
  {
    key: 'month_close', area: 'Money', label: 'Month closed', help: 'How last month ended, on the 1st.', at: '10:00',
    find({ db, today, money }) {
      if (Number(today.slice(8)) > 3) return [];
      const month = addDays(today.slice(0, 8) + '01', -1).slice(0, 7);
      const s = money.getSettings(db);
      const f = money.monthFigures(db, month, s);
      if (!(s.cap > 0) || !f.hasData) return [];
      const spent = (s.rent || 0) + f.variable;
      const over = spent - s.cap;
      const name = MONTHS[Number(month.slice(5)) - 1];
      return [{ ref: month, title: `${name} ${over > 0 ? 'went over' : 'came in under'} your cap`, body: `${inr(spent)} spent, ${inr(over)} ${over > 0 ? 'over' : 'under'}.`, safe: 'Tap to see where it went.', url: '/money' }];
    },
  },
  {
    key: 'merchants', area: 'Money', label: 'Merchants to name', help: 'Sunday mornings, if three or more are waiting.', at: '11:00',
    find({ db, today }) {
      if (weekday(today) !== 0) return [];
      const n = db.prepare("SELECT COUNT(DISTINCT payee) n FROM money_tx WHERE type IN ('spend', 'spend_fund') AND category IS NULL").get().n;
      return n >= 3 ? [{ ref: today, title: `${n} merchants to name`, body: 'One tap each, and they sort themselves from then on.', url: '/money/review' }] : [];
    },
  },
  {
    key: 'bank_silent', area: 'Money', label: 'Bank emails stopped', help: 'After 10 quiet days, since totals would be wrong.', at: '10:00',
    find({ db, today, money }) {
      return db.prepare('SELECT source, last_seen FROM money_source_seen WHERE last_seen < ?').all(addDays(today, -10))
        .filter(r => money.COUNTED_SOURCES.includes(r.source))
        .map(r => ({ ref: `${r.source}:${r.last_seen}`, title: `No ${r.source} emails for ${gapDays(r.last_seen, today)} days`, body: 'Your spending totals may be missing payments. Check that the alerts still arrive.', url: '/money/review' }));
    },
  },
  {
    key: 'goal_checkin', area: 'Goals', label: 'Sunday check-in', help: 'Sundays at 7 pm, if you have not checked in.', at: '19:00', must: true,
    find({ db, today }) {
      const p = plan(db);
      if (!p || weekday(today) !== 0 || Number(today.slice(0, 4)) !== p.year) return [];
      const week = Math.min(52, Math.floor(gapDays(`${p.year}-01-01`, today) / 7) + 1);
      if (p.checkins.some(c => c.week === week)) return [];
      return [{ ref: `${p.year}-${week}`, title: 'Sunday check-in', body: 'Five minutes: see what slipped and pick three things for next week.', url: '/goals?checkin=1' }];
    },
  },
  {
    key: 'goal_step', area: 'Goals', label: 'Goal steps', help: 'Two days before a step is due, and the day after if missed.', at: '09:00',
    find({ db, today }) {
      const p = plan(db);
      if (!p) return [];
      return p.goals.flatMap(g => g.milestones.filter(x => !x.done).flatMap(x => {
        const d = gapDays(today, x.due);
        const url = `/goals/all/${g.id}`;
        if (d >= 0 && d <= 2) return [{ ref: `${x.id}:${x.due}`, title: d === 0 ? 'Due today' : d === 1 ? 'Due tomorrow' : 'Due in 2 days', body: x.text, safe: 'A goal step is coming up.', url }];
        if (d < 0 && d >= -3) return [{ ref: `${x.id}:${x.due}:late`, title: 'A goal step is overdue', body: `${x.text}. Do it, or move the date.`, safe: 'Do it, or move the date.', url }];
        return [];
      }));
    },
  },
];
const AREAS = ['Goals', 'Money', 'Fitness', 'Cook'];
// Bank data and the plan are never served without a password, so neither are their alerts.
const allowed = r => authEnabled() || !['Money', 'Goals'].includes(r.area);

/* ── settings ── */
const DEFAULTS = { off: [], food_time: '21:00', large_amount: 5000, quiet_from: '22:30', quiet_to: '08:00', daily_limit: 3, hide_amounts: true };
const isTime = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || '');

function getSettings(db) {
  const row = db.prepare('SELECT value FROM notification_settings WHERE id = 1').get();
  if (row) return { ...DEFAULTS, ...JSON.parse(row.value) };
  // First run: carry over the switches that used to live on each subscribed device.
  const subs = db.prepare('SELECT * FROM push_subscriptions').all();
  const next = { ...DEFAULTS };
  if (subs.length) {
    const on = c => subs.some(s => s[c]);
    next.off = [['measurement_reminder', 'waist'], ['stale_workout', 'open_workout'], ['food_reminder', 'food'], ['goal_checkin', 'goal_checkin']].filter(([c]) => !on(c)).map(([, k]) => k);
    const t = (subs.find(s => s.food_reminder) || {}).food_reminder_time;
    if (isTime(t)) next.food_time = t;
  } else next.off = ['food'];
  return saveSettings(db, next);
}
function saveSettings(db, s) {
  const int = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : d; };
  const next = {
    off: RULES.map(r => r.key).filter(k => Array.isArray(s.off) && s.off.includes(k)),
    food_time: isTime(s.food_time) ? s.food_time : DEFAULTS.food_time,
    large_amount: int(s.large_amount, 100, 1e7, DEFAULTS.large_amount),
    quiet_from: isTime(s.quiet_from) ? s.quiet_from : DEFAULTS.quiet_from,
    quiet_to: isTime(s.quiet_to) ? s.quiet_to : DEFAULTS.quiet_to,
    daily_limit: int(s.daily_limit, 1, 20, DEFAULTS.daily_limit),
    hide_amounts: s.hide_amounts !== false,
  };
  db.prepare('INSERT INTO notification_settings (id, value) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value').run(JSON.stringify(next));
  return next;
}
// The quiet window may cross midnight.
const inQuiet = (t, from, to) => (from === to ? false : from < to ? t >= from && t < to : t >= from || t < to);

/* ── delivery ── */
// The key pair that identifies this server to Apple and Google. Environment variables win;
// otherwise a pair is made once and kept in the database, because devices are tied to it.
// The private half must never leave the server: push_keys is blocked in lib/mcpTools.js
// and left out of routes/export.js.
let keys = null;
function vapid(db = getDB()) {
  if (keys) return keys;
  const { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv } = process.env;
  if (pub && priv) keys = { publicKey: pub, privateKey: priv };
  else {
    const made = webpush.generateVAPIDKeys();
    db.prepare('INSERT OR IGNORE INTO push_keys (id, public_key, private_key) VALUES (1, ?, ?)').run(made.publicKey, made.privateKey);
    keys = db.prepare('SELECT public_key AS publicKey, private_key AS privateKey FROM push_keys WHERE id = 1').get();
  }
  webpush.setVapidDetails('mailto:noreply@earned.app', keys.publicKey, keys.privateKey);
  return keys;
}
function pushReady() { try { return !!vapid().publicKey; } catch (e) { console.error('[NOTIFY] push keys:', e.message); return false; } }

async function sendToAll(db, payload) {
  if (!pushReady()) return 0;
  let ok = 0;
  for (const sub of db.prepare('SELECT id, keys_json FROM push_subscriptions').all()) {
    try { await webpush.sendNotification(JSON.parse(sub.keys_json), JSON.stringify(payload)); ok++; } catch (err) {
      if (err.statusCode === 410 || err.statusCode === 404) db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(sub.id);
      else console.error('[NOTIFY] push failed:', err.statusCode || err.message);
    }
  }
  return ok;
}
const unread = db => db.prepare('SELECT area, COUNT(*) n FROM notifications WHERE read_at IS NULL GROUP BY area').all().filter(r => allowed(r)).reduce((a, r) => a + r.n, 0);

/* ── the run ── */
async function run(db = getDB(), now = new Date(), send = sendToAll) {
  const ist = new Date(now.getTime() + 330 * 60000).toISOString();
  const today = ist.slice(0, 10), time = ist.slice(11, 16);
  const settings = getSettings(db);
  const quiet = inQuiet(time, settings.quiet_from, settings.quiet_to);
  const ctx = { db, today, settings, money: require('../routes/money') };
  const fresh = [];
  for (const r of RULES) {
    if (settings.off.includes(r.key) || !allowed(r)) continue;
    // Quiet hours hold a rule back instead of losing it: it runs again once they end.
    // The food reminder is set by hand, so its own time wins.
    if (quiet && !r.timed) continue;
    if (time < (r.timed ? settings.food_time : r.at || '00:00')) continue;
    let found = [];
    try { found = r.find(ctx); } catch (e) { console.error(`[NOTIFY] rule ${r.key}:`, e.message); }
    for (const n of found) {
      const res = db.prepare('INSERT OR IGNORE INTO notifications (rule, ref, area, title, body, url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(r.key, n.ref, r.area, n.title, n.body, n.url, now.toISOString());
      if (res.changes) fresh.push({ ...n, id: Number(res.lastInsertRowid), must: !!r.must });
    }
  }
  if (!fresh.length) return { found: 0, pushed: false };

  const used = db.prepare('SELECT COUNT(DISTINCT push_id) n FROM notifications WHERE push_id LIKE ?').get(`${today}%`).n;
  if (used >= settings.daily_limit && !fresh.some(n => n.must)) return { found: fresh.length, pushed: false };
  const text = n => (settings.hide_amounts && n.safe ? n.safe : n.body);
  const clean = n => (settings.hide_amounts ? n.title.replace(/₹[\d,]+ /, 'Money ') : n.title);
  const one = fresh[0];
  const payload = fresh.length === 1
    ? { title: clean(one), body: text(one), url: `${one.url}${one.url.includes('?') ? '&' : '?'}n=${one.id}` }
    : { title: `${fresh.length} things for you`, body: fresh.slice(0, 4).map(clean).join('\n') + (fresh.length > 4 ? `\nand ${fresh.length - 4} more` : ''), url: '/notifications' };
  // Claim the slot before sending, so a second run cannot send the same thing.
  const mark = db.prepare('UPDATE notifications SET push_id = ? WHERE id = ?');
  const pid = `${today}:${one.id}`;
  for (const n of fresh) mark.run(pid, n.id);
  const sent = await send(db, { ...payload, badge: unread(db) });
  if (!sent) for (const n of fresh) mark.run(null, n.id);
  return { found: fresh.length, pushed: !!sent, payload };
}

let lastRun = null, busy = false, timer = null;
async function tick() {
  if (busy) return;
  busy = true;
  lastRun = new Date().toISOString();
  try { await run(); getDB().prepare("DELETE FROM notifications WHERE created_at < ?").run(new Date(Date.now() - 90 * DAY).toISOString()); } catch (e) { console.error('[NOTIFY] run failed:', e.message); } finally { busy = false; }
}
function start() {
  if (timer) return;
  timer = setInterval(tick, 5 * 60 * 1000);
  timer.unref();
  setTimeout(tick, 20 * 1000).unref();
}

module.exports = { RULES, AREAS, DEFAULTS, allowed, getSettings, saveSettings, inQuiet, run, tick, start, unread, pushReady, vapid, lastRun: () => lastRun };
