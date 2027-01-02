const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');

const DB = path.join(__dirname, '..', 'data', 'test-year.db');
let y, db, year, push;
const wipe = () => ['', '-wal', '-shm'].forEach(s => { try { fs.unlinkSync(DB + s); } catch {} });
before(async () => {
  wipe();
  fs.mkdirSync(path.dirname(DB), { recursive: true });
  process.env.DATABASE_PATH = DB;
  // The client file is an ES module in a package without "type": load it from its source.
  const src = fs.readFileSync(path.join(__dirname, '..', 'client', 'src', 'lib', 'yearPlan.js'), 'utf8');
  y = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  const d = require('../db/database'); d.initDB(); db = d.getDB();
  year = require('../routes/year');
  push = require('../routes/push');
});
after(() => { db.close(); wipe(); setImmediate(() => process.exit()); });

const line = o => ({ id: 'm', label: 'Weight', kind: 'line', unit: 'kg', start: 80, target: 70, from: '2027-01-01', by: '2027-04-11', log: [], ...o });
const plan = (goals = [], o = {}) => ({ version: 1, year: 2027, goals, checkins: [], actions: [], changes: [], money: {}, ...o });
const goal = (metrics = [], milestones = []) => ({ id: 'g', title: 'G', metrics, milestones });

test('a downward goal is on pace near the line and behind above it', () => {
  assert.equal(y.expectedAt(line(), '2027-02-20'), 75);
  assert.equal(y.metricStatus(line({ log: [{ d: '2027-02-20', v: 75.5 }] }), '2027-02-20'), 'pace');
  assert.equal(y.metricStatus(line({ log: [{ d: '2027-02-20', v: 78 }] }), '2027-02-20'), 'behind');
  assert.equal(y.metricStatus(line({ log: [{ d: '2027-02-20', v: 70 }] }), '2027-02-20'), 'done');
});
test('silence for over three weeks asks for a number; a future start does not', () => {
  assert.equal(y.metricStatus(line(), '2027-01-20'), 'pace');
  assert.equal(y.metricStatus(line(), '2027-01-25'), 'stale');
  assert.equal(y.metricStatus(line({ from: '2027-02-01' }), '2027-01-25'), 'later');
});
test('needed and recent pace are per week', () => {
  const m = line({ log: [{ d: '2027-01-01', v: 80 }, { d: '2027-01-15', v: 79 }] });
  assert.equal(y.recentPace(m), -0.5);
  assert.ok(Math.abs(y.neededPace(m, '2027-02-28') - -1.5) < 1e-9);
});
test('a best effort is not lowered by a shorter one later', () => {
  assert.equal(y.current(line({ start: 0, target: 10, best: true, log: [{ d: '2027-01-02', v: 6 }, { d: '2027-01-09', v: 3 }] })), 6);
});
test('budget months: the running month is never won early, and a loan raises the limit from its month', () => {
  const m = { id: 'c', label: 'Spend', kind: 'cap', start: 0, target: 9, limit: 80, extra: 20, extraFrom: '2027-02', from: '2027-01-01', by: '2027-12-31', log: [{ d: '2027-01', v: 90 }, { d: '2027-02', v: 95 }, { d: '2027-03', v: 10 }] };
  const c = y.capSummary(m, '2027-03-10');
  assert.deepEqual(c.cells.slice(0, 4).map(x => x.state), ['lost', 'won', 'open', 'open']);
  assert.equal(c.missesLeft, 2);
});
test('an overdue step puts the whole goal behind and is named first', () => {
  const g = goal([], [{ id: 'a', text: 'Ring them', due: '2027-01-10', done: null }]);
  assert.equal(y.goalStatus(g, '2027-01-11'), 'behind');
  assert.match(y.nextNeed(g, '2027-01-11'), /^Overdue since 10 Jan: Ring them/);
  g.milestones[0].done = '2027-01-09';
  assert.equal(y.goalStatus(g, '2027-01-11'), 'done');
});
test('hydrate reads live numbers, and typed runs still count beside synced ones', () => {
  const v = y.hydrate(plan([goal([line({ source: 'weight', log: [{ d: '2027-01-01', v: 1 }] }), line({ id: 'r', source: 'run', log: [{ d: '2027-01-03', v: 4 }] })])]),
    { weight: [{ d: '2027-01-02', v: 79 }], run: [{ d: '2027-01-02', v: 3 }] });
  assert.deepEqual(v.goals[0].metrics.map(m => m.log.map(e => e.v)), [[79], [3, 4]]);
});
test('projection: savings first, rest to the trip, and a shortfall drains the trip fund', () => {
  const base = { pay: 100, spend: 60, loan: 20, loanFrom: 11, fundMonthly: 15, fundAfterRaise: 30, raiseMonth: 12, raisePay: 150, fundNow: 10, tripNow: 5, fromMonth: 10, tripMonth: 11 };
  const r = y.project(base, 2027);
  assert.deepEqual(r.rows.map(x => [x.fund, x.trip]), [[25, 30], [40, 35], [70, 35]]);
  assert.equal(y.project({ ...base, spend: 110 }, 2027).rows[0].trip, -5);
  assert.equal(y.project({ ...base, spend: 110 }, 2027).shortMonths, 2);
});
test('weekly averages step back seven days from the newest log', () => {
  const rows = Array.from({ length: 14 }, (_, i) => ({ d: y.addDays('2027-01-01', i), v: i < 7 ? 80 : 79 }));
  assert.deepEqual(year.weekly(rows), [{ d: '2027-01-07', v: 80 }, { d: '2027-01-14', v: 79 }]);
});
test('fund balance matches opening plus later moves, less trip money moved back', () => {
  db.prepare("INSERT INTO money_settings (key, value) VALUES ('settings', ?)").run(JSON.stringify({ cap: 80, rent: 26, trip_opening: 100, emergency_opening: 30, balances_as_of: '2026-12-10' }));
  const t = db.prepare("INSERT INTO money_tx (source_id, source, bank, instrument, direction, amount, payee, date, type, fund) VALUES (?, 'T', 'T', 'account', ?, ?, 'x', ?, ?, ?)");
  t.run('1', 'out', 999, '2026-12-01', 'saved', 'trip');
  t.run('2', 'out', 50, '2026-12-20', 'saved', 'trip');
  t.run('3', 'in', 20, '2027-01-01', 'transfer', 'trip');
  t.run('4', 'out', 15, '2027-01-01', 'saved', 'emergency');
  t.run('5', 'out', 40, '2027-01-01', 'spend', null);
  const a = year.autoSeries(db, 2027);
  assert.equal(a.trip.at(-1).v, 130);
  assert.equal(a.emergency.at(-1).v, 45);
  assert.deepEqual(a.spend[0], { d: '2027-01', v: 66 });
});
test('a broken plan is refused with a reason', () => {
  assert.equal(year.problem(plan([goal([line()])])), null);
  assert.match(year.problem({ hello: 1 }), /not a goals plan/);
  assert.match(year.problem(plan([goal([line({ target: 'x' })])])), /incomplete/);
  assert.match(year.problem(plan([goal([line({ by: '2026-01-01' })])])), /must end after/);
  assert.match(year.problem(plan([goal([], [{ id: 'a', text: 't', due: 'soon' }])])), /needs a date/);
});
test('the Sunday reminder is due from 7 pm IST, once, and only without a check-in', async () => {
  const sunday = new Date('2027-01-03T13:30:00Z'); // 19:00 IST
  assert.equal(year.checkinDue(db, sunday), null, 'no plan yet');
  db.prepare('INSERT INTO year_plan (id, plan) VALUES (1, ?)').run(JSON.stringify(plan()));
  assert.equal(year.checkinDue(db, new Date('2027-01-03T13:29:00Z')), null);
  assert.equal(year.checkinDue(db, new Date('2027-01-04T13:30:00Z')), null);
  assert.equal(year.checkinDue(db, sunday), '2027-1');
  assert.equal(await push.sendGoalCheckin(db, sunday), true);
  assert.equal(await push.sendGoalCheckin(db, sunday), false);
  db.prepare('UPDATE year_plan SET plan = ?').run(JSON.stringify(plan([], { checkins: [{ week: 1 }] })));
  assert.equal(year.checkinDue(db, sunday), null);
});
