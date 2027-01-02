const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');

const DB = path.join(__dirname, '..', 'data', 'test-notify.db');
const wipe = () => ['', '-wal', '-shm'].forEach(s => { try { fs.unlinkSync(DB + s); } catch {} });
let db, notify, pushes;
const send = async (_, p) => { pushes.push(p); return 1; };
// Times are written in IST.
const at = s => new Date(Date.parse(s + ':00Z') - 330 * 60000);
const go = (when, s = send) => notify.run(db, at(when), s);
const only = (...keys) => set({ off: notify.RULES.map(r => r.key).filter(k => !keys.includes(k)) });
const set = s => notify.saveSettings(db, { ...notify.getSettings(db), ...s });
const rows = () => db.prepare('SELECT rule, ref, title, body, push_id FROM notifications ORDER BY id').all();
let sid = 0;
const tx = (o = {}) => { const t = { amount: 100, date: '2027-01-10', type: 'spend', payee: 'Shop', channel: null, category: 'Shopping', ...o };
  db.prepare("INSERT INTO money_tx (source_id, source, bank, instrument, direction, amount, payee, date, type, channel, category) VALUES (?, 'T', 'T', 'card', 'out', ?, ?, ?, ?, ?, ?)").run('n' + sid++, t.amount, t.payee, t.date, t.type, t.channel, t.category); };

before(() => {
  wipe(); fs.mkdirSync(path.dirname(DB), { recursive: true });
  process.env.DATABASE_PATH = DB; process.env.APP_PASSWORD = 'x';
  const d = require('../db/database'); d.initDB(); db = d.getDB();
  notify = require('../lib/notify');
});
after(() => { db.close(); wipe(); });
beforeEach(() => {
  pushes = [];
  for (const t of ['notifications', 'notification_settings', 'push_subscriptions', 'weight_logs', 'measurement_logs', 'food_logs', 'workout_sessions', 'rest_days', 'reward_bank_ledger', 'money_tx', 'money_source_seen', 'year_plan', 'recipe_batches']) db.prepare(`DELETE FROM ${t}`).run();
  db.prepare("INSERT INTO money_settings (key, value) VALUES ('settings', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify({ cap: 1000, rent: 200 }));
});

test('the same occasion is said once, however often the engine runs', async () => {
  only('large_payment'); tx({ amount: 6000 });
  await go('2027-01-10T12:00'); await go('2027-01-10T12:05'); await go('2027-01-11T12:00');
  assert.equal(rows().length, 1); assert.equal(pushes.length, 1);
});
test('quiet hours hold an alert until morning instead of dropping it', async () => {
  only('large_payment'); tx({ amount: 6000 });
  await go('2027-01-10T23:30'); await go('2027-01-11T07:59');
  assert.equal(rows().length, 0);
  await go('2027-01-11T08:00');
  assert.equal(pushes.length, 1);
});
test('quiet window logic, including over midnight and switched off', () => {
  const q = notify.inQuiet;
  assert.deepEqual([q('23:00', '22:30', '08:00'), q('07:59', '22:30', '08:00'), q('08:00', '22:30', '08:00'), q('13:00', '12:00', '14:00'), q('03:00', '08:00', '08:00')], [true, true, false, true, false]);
});
test('alerts found together go out as one push', async () => {
  only('large_payment'); tx({ amount: 6000 }); tx({ amount: 7000, payee: 'B' });
  const r = await go('2027-01-10T12:00');
  assert.equal(pushes.length, 1); assert.equal(rows().length, 2);
  assert.match(r.payload.title, /2 things/); assert.equal(r.payload.url, '/notifications');
});
test('past the daily limit alerts still reach the list, and the check-in still pushes', async () => {
  only('large_payment', 'goal_checkin'); set({ daily_limit: 1 });
  db.prepare('INSERT INTO year_plan (id, plan) VALUES (1, ?)').run(JSON.stringify({ year: 2027, goals: [], checkins: [] }));
  tx({ amount: 6000 }); await go('2027-01-10T12:00');
  tx({ amount: 7000 }); await go('2027-01-10T13:00');
  assert.equal(pushes.length, 1); assert.equal(rows().length, 2);
  await go('2027-01-10T19:00'); // a Sunday
  assert.equal(pushes.length, 2); assert.match(pushes[1].title, /check-in/);
});
test('a push nobody received does not use up the daily limit', async () => {
  only('large_payment'); set({ daily_limit: 1 });
  tx({ amount: 6000 }); await go('2027-01-10T12:00', async () => 0);
  tx({ amount: 7000 }); await go('2027-01-10T13:00');
  assert.equal(pushes.length, 1);
});
test('hidden amounts never reach the lock screen, but the list keeps them', async () => {
  only('large_payment', 'budget'); tx({ amount: 6000 });
  await go('2027-01-10T12:00');
  assert.doesNotMatch(JSON.stringify(pushes), /₹|6,000/);
  assert.match(rows().find(r => r.rule === 'large_payment').body, /₹6,000 to Shop/);
  db.prepare('DELETE FROM notifications').run(); set({ hide_amounts: false, off: notify.RULES.map(r => r.key).filter(k => k !== 'large_payment') });
  await go('2027-01-10T12:00');
  assert.match(pushes.at(-1).body, /₹6,000/);
});
test('no rule puts an amount in its lock-screen wording', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'notify.js'), 'utf8');
  for (const m of src.matchAll(/safe: (`[^`]*`|'[^']*')/g)) assert.doesNotMatch(m[1], /inr\(|amount/);
});
test('cap: 80% once, passing it once, and 80% near month end is silent', async () => {
  only('budget');
  tx({ amount: 620, date: '2027-01-05' }); await go('2027-01-10T12:00'); await go('2027-01-12T12:00');
  assert.deepEqual(rows().map(r => r.ref), ['2027-01:80']);
  tx({ amount: 300, date: '2027-01-13' }); await go('2027-01-13T12:00');
  assert.deepEqual(rows().map(r => r.ref), ['2027-01:80', '2027-01:over']);
  tx({ amount: 620, date: '2027-02-05' }); await go('2027-02-26T12:00');
  assert.equal(rows().length, 2);
});
test('month close reports the month before, in the first days only', async () => {
  only('month_close'); tx({ amount: 900, date: '2026-12-20' });
  await go('2027-01-04T12:00'); assert.equal(rows().length, 0);
  await go('2027-01-01T12:00');
  assert.match(rows()[0].title, /December went over/); assert.match(rows()[0].body, /₹1,100 spent, ₹100 over/);
});
test('weigh-in nudges at 3, 6 and 9 days, then stops', async () => {
  only('weigh_in'); db.prepare("INSERT INTO weight_logs (date, weight_kg) VALUES ('2027-01-01', 80)").run();
  for (let d = 2; d <= 28; d++) await go(`2027-01-${String(d).padStart(2, '0')}T09:00`);
  assert.equal(rows().length, 3);
});
test('gym: fires once when sessions left fill the days left, not on rest or trained days', async () => {
  only('gym'); db.prepare('UPDATE goal SET gym_frequency = 3 WHERE id = 1').run();
  const done = d => db.prepare("INSERT INTO workout_sessions (date, workout_type, completed) VALUES (?, 'upper_a', 1)").run(d);
  done('2027-01-04'); // Monday
  await go('2027-01-08T17:00'); assert.equal(rows().length, 0); // 2 left, 3 days
  await go('2027-01-09T17:00'); await go('2027-01-10T17:00');
  assert.equal(rows().length, 1); assert.match(rows()[0].title, /2 gym sessions left/);
});
test('goal steps: two days ahead, then once when late; moving the date starts over', async () => {
  only('goal_step');
  const save = due => { db.prepare('DELETE FROM year_plan').run(); db.prepare('INSERT INTO year_plan (id, plan) VALUES (1, ?)').run(JSON.stringify({ year: 2027, checkins: [], goals: [{ id: 'g', milestones: [{ id: 's', text: 'Ring them', due, done: null }] }] })); };
  save('2027-01-15');
  for (let d = 10; d <= 22; d++) await go(`2027-01-${d}T10:00`);
  assert.deepEqual(rows().map(r => r.ref), ['s:2027-01-15', 's:2027-01-15:late']);
  save('2027-01-25'); await go('2027-01-23T10:00');
  assert.equal(rows().length, 3);
});
test('renewals only for automatic charges, the day before', async () => {
  only('renewal');
  tx({ payee: 'Auto', amount: 500, date: '2026-12-11', channel: 'si' });
  tx({ payee: 'Habit', amount: 500, date: '2026-11-11' }); tx({ payee: 'Habit', amount: 500, date: '2026-12-11' });
  await go('2027-01-10T12:00');
  assert.deepEqual(rows().map(r => r.ref), ['Auto:2027-01-11']);
});
test('food reminder keeps its own time, even inside quiet hours', async () => {
  only('food'); set({ food_time: '22:45' });
  await go('2027-01-10T22:40'); assert.equal(rows().length, 0);
  await go('2027-01-10T22:45'); assert.equal(pushes.length, 1);
});
test('old per-device switches carry over, and bad settings fall back', () => {
  db.prepare("INSERT INTO push_subscriptions (endpoint, keys_json, measurement_reminder, stale_workout, food_reminder, food_reminder_time, goal_checkin) VALUES ('e', '{}', 0, 1, 1, '20:15', 1)").run();
  const s = notify.getSettings(db);
  assert.deepEqual(s.off, ['waist']); assert.equal(s.food_time, '20:15');
  const b = notify.saveSettings(db, { off: ['nope', 'gym'], quiet_from: '99:00', daily_limit: -4, large_amount: 'x' });
  assert.deepEqual(b, { ...notify.DEFAULTS, off: ['gym'] });
});
test('without env keys the server makes one pair, keeps it, and never exposes it', () => {
  const k = notify.vapid(db);
  assert.equal(Buffer.from(k.publicKey, 'base64url').length, 65);
  delete require.cache[require.resolve('../lib/notify')];
  assert.equal(require('../lib/notify').vapid(db).publicKey, k.publicKey);
  const mcp = require('../lib/mcpTools');
  const read = mcp.callTool(db, 'query', { sql: 'SELECT private_key FROM push_keys' });
  assert.doesNotMatch(JSON.stringify(read), new RegExp(k.privateKey));
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'routes', 'export.js'), 'utf8'), /'push_keys'/);
});
test('money and goal alerts need the app password', async () => {
  only('large_payment'); tx({ amount: 6000 });
  delete process.env.APP_PASSWORD;
  await go('2027-01-10T12:00'); assert.equal(rows().length, 0);
  process.env.APP_PASSWORD = 'x';
  await go('2027-01-10T12:05'); assert.equal(rows().length, 1);
});
test('one broken rule does not stop the others', async () => {
  only('large_payment', 'food'); tx({ amount: 6000 });
  const r = notify.RULES.find(x => x.key === 'food'), old = r.find; r.find = () => { throw new Error('boom'); };
  await go('2027-01-10T21:30'); r.find = old;
  assert.equal(rows().length, 1);
});
