// Goals module logic: dates, pace, status and the what-if projection. No React, no DOM,
// so tests/yearPlan.test.js can run it directly.
const DAY = 86400000;
export const ts = d => Date.parse(d + 'T00:00:00Z');
export const iso = t => new Date(t).toISOString().slice(0, 10);
export const addDays = (d, n) => iso(ts(d) + n * DAY);
export const daysBetween = (a, b) => Math.round((ts(b) - ts(a)) / DAY);
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const nice = d => `${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]}`;
export const weekOf = (d, year) => Math.max(1, Math.min(52, Math.floor(daysBetween(`${year}-01-01`, d) / 7) + 1));
export const uid = () => Math.random().toString(36).slice(2, 9);

export function fmt(v, unit = '') {
  if (v == null || Number.isNaN(v)) return 'none yet';
  if (unit === '₹') return (v < 0 ? '-' : '') + '₹' + Math.round(Math.abs(v)).toLocaleString('en-IN');
  const n = Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-IN') : String(+(+v).toFixed(1));
  return unit ? `${n} ${unit}` : n;
}

/* ---------- metrics ---------- */
// Where a number can come from. Anything but 'manual' is read from the rest of the app.
export const SOURCES = {
  manual: 'I type it in', weight: 'Weight log', waist: 'Waist log', spend: 'Money: monthly spend',
  emergency: 'Money: emergency fund', trip: 'Money: trip fund', run: 'Apple Health runs',
};
export const isAuto = m => !!m.source && m.source !== 'manual' && m.source !== 'run';
// Runs only arrive if Apple Health is connected, so typed-in runs count too.
export function hydrate(plan, auto) {
  return { ...plan, goals: plan.goals.map(g => ({ ...g, metrics: g.metrics.map(m => {
    const live = m.source && auto[m.source] ? auto[m.source] : [];
    const by = new Map([...live, ...(isAuto(m) ? [] : m.log)].map(e => [e.d, e]));
    return { ...m, typed: m.log, log: [...by.values()].sort((a, b) => a.d.localeCompare(b.d)) };
  }) })) };
}
// Setting a number twice for the same day replaces it.
export const putLog = (m, d, v) => { m.log = [...m.log.filter(e => e.d !== d), { d, v }].sort((a, b) => a.d.localeCompare(b.d)); };
const sorted = m => [...(m.log || [])].sort((a, b) => a.d.localeCompare(b.d));
export const latest = m => sorted(m).at(-1) || null;
// A best effort stays yours, so a shorter run later does not lower it.
export const current = m => {
  if (!latest(m)) return m.start;
  return m.best ? Math.max(m.start, ...m.log.map(e => e.v)) : latest(m).v;
};
const isDown = m => m.target < m.start;
export const reached = m => (isDown(m) ? current(m) <= m.target : current(m) >= m.target);

// Where a straight line from start to target says you should be on day d.
export function expectedAt(m, d) {
  const span = daysBetween(m.from, m.by) || 1;
  const p = Math.max(0, Math.min(1, daysBetween(m.from, d) / span));
  return m.start + (m.target - m.start) * p;
}

// Change per week over roughly the last four weeks of entries.
export function recentPace(m) {
  const s = sorted(m);
  if (s.length < 2) return null;
  const last = s.at(-1);
  const win = s.filter(e => daysBetween(e.d, last.d) <= 29);
  const first = win[0];
  const days = daysBetween(first.d, last.d);
  return days < 6 ? null : ((last.v - first.v) / days) * 7;
}
export function neededPace(m, d) {
  const weeks = daysBetween(d, m.by) / 7;
  return weeks <= 0 ? null : (m.target - current(m)) / weeks;
}

// The month's limit, including a fixed cost such as a loan that starts partway through the year.
export const limitFor = (m, key) => m.limit + (m.extra && key >= m.extraFrom ? m.extra : 0);
export function capSummary(m, d) {
  const log = Object.fromEntries((m.log || []).map(e => [e.d, e.v]));
  const year = m.from.slice(0, 4);
  const cells = MONTHS.map((name, i) => {
    const key = `${year}-${String(i + 1).padStart(2, '0')}`;
    const over = key < d.slice(0, 7);
    const v = log[key];
    return { key, name, v, limit: limitFor(m, key), closed: over, state: v == null ? (over ? 'missing' : 'open') : v <= limitFor(m, key) ? (over ? 'won' : 'open') : 'lost' };
  });
  const won = cells.filter(c => c.state === 'won').length;
  const lost = cells.filter(c => c.state === 'lost').length;
  return { cells, won, lost, missesLeft: 12 - m.target - lost };
}

export function metricStatus(m, d) {
  if (m.kind === 'cap') {
    const s = capSummary(m, d);
    if (s.won >= m.target) return 'done';
    if (s.missesLeft < 0) return 'behind';
    if (s.cells.some(c => c.state === 'missing') && +d.slice(8, 10) > 7) return 'stale';
    return 'pace';
  }
  if (reached(m)) return 'done';
  if (d < m.from) return 'later';
  if (d > m.by) return 'behind';
  const l = latest(m);
  if (daysBetween(l && l.d > m.from ? l.d : m.from, d) > 21 && m.kind !== 'count') return 'stale';
  // No entry yet is missing evidence, not a missed target. Counts do start at a true zero.
  if (!l && m.kind !== 'count') return 'pace';
  const exp = expectedAt(m, d), cur = current(m);
  if (m.kind === 'count') return cur < Math.floor(exp) ? 'behind' : 'pace';
  const slack = Math.abs(m.target - m.start) * 0.08;
  return (isDown(m) ? cur <= exp + slack : cur >= exp - slack) ? 'pace' : 'behind';
}

export const STATUS = {
  behind: 'Behind', stale: 'Needs a number', pace: 'On pace', later: 'Not started', done: 'Done',
};
export function goalStatus(g, d) {
  const ms = g.metrics.map(m => metricStatus(m, d));
  const open = g.milestones.filter(x => !x.done);
  if (open.some(x => x.due < d) || ms.includes('behind')) return 'behind';
  if (ms.includes('stale')) return 'stale';
  if (!open.length && ms.every(s => s === 'done') && (ms.length || g.milestones.length)) return 'done';
  if (ms.every(s => s === 'later' || s === 'done') && !open.some(x => daysBetween(d, x.due) <= 60)) return 'later';
  return 'pace';
}

// One plain sentence on what the goal needs next.
export function nextNeed(g, d) {
  const late = g.milestones.filter(x => !x.done && x.due < d).sort((a, b) => a.due.localeCompare(b.due))[0];
  if (late) return `Overdue since ${nice(late.due)}: ${late.text}`;
  for (const m of g.metrics) {
    const s = metricStatus(m, d);
    if (s === 'stale') return `Add a recent number for ${m.label.toLowerCase()}`;
    if (s === 'behind' && m.kind !== 'cap') {
      const n = neededPace(m, d);
      return n == null ? `${m.label} missed its ${nice(m.by)} date. Set a new one or let it go` : `${m.label}: ${paceWords(n, m.unit)} needed from here`;
    }
  }
  const next = g.milestones.filter(x => !x.done).sort((a, b) => a.due.localeCompare(b.due))[0];
  const live = g.metrics.find(m => m.kind === 'line' && metricStatus(m, d) === 'pace');
  if (next && (!live || daysBetween(d, next.due) <= 30)) return `By ${nice(next.due)}: ${next.text}`;
  if (live) return `${live.label}: ${paceWords(neededPace(live, d), live.unit)} gets you there`;
  const count = g.metrics.find(m => m.kind !== 'line' && metricStatus(m, d) !== 'done');
  if (count && count.kind === 'count') return d < count.from ? `Starts ${nice(count.from)}` : `${fmt(count.target - current(count))} to go by ${nice(count.by)}`;
  if (count) { const c = capSummary(count, d); return `${c.missesLeft} over-budget ${c.missesLeft === 1 ? 'month' : 'months'} left to spare`; }
  return next ? `By ${nice(next.due)}: ${next.text}` : 'Nothing outstanding';
}
export function paceWords(n, unit) {
  if (n == null) return '';
  const a = Math.abs(n);
  const s = unit === '₹' ? fmt(Math.round(a / 50) * 50, '₹') : `${a < 1 ? a.toFixed(2) : a.toFixed(1)}${unit ? ' ' + unit : ''}`;
  return `${n < 0 ? 'losing' : 'adding'} ${s} a week`;
}

/* ---------- this week ---------- */
export function upcoming(state, d, days = 400) {
  return state.goals.flatMap(g => g.milestones.filter(x => !x.done).map(x => ({ ...x, goal: g })))
    .filter(x => daysBetween(d, x.due) <= days).sort((a, b) => a.due.localeCompare(b.due));
}
export function suggestions(state, d) {
  const out = upcoming(state, d, 21).map(x => x.text);
  for (const g of state.goals) if (['behind', 'stale'].includes(goalStatus(g, d))) out.push(nextNeed(g, d));
  return [...new Set(out)].slice(0, 6);
}

/* ---------- money ---------- */
export function project(p, year) {
  const rows = [];
  let fund = +p.fundNow || 0, trip = +p.tripNow || 0;
  for (let m = +p.fromMonth || 1; m <= 12; m++) {
    const raised = p.raiseMonth > 0 && m >= p.raiseMonth;
    const pay = raised ? +p.raisePay : +p.pay;
    const loan = m >= p.loanFrom ? +p.loan : 0;
    const left = pay - loan - p.spend - (p.other || 0);
    const wantFund = raised ? +p.fundAfterRaise : +p.fundMonthly;
    const toFund = Math.max(0, Math.min(left, wantFund));
    fund += toFund;
    const toTrip = m <= p.tripMonth ? left - toFund : 0;
    trip += toTrip;
    rows.push({ key: `${year}-${String(m).padStart(2, '0')}`, name: MONTHS[m - 1], month: m, left, fund, trip });
  }
  if (!rows.length) return { rows, fundEnd: fund, tripAt: trip, shortMonths: 0 };
  const atTrip = [...rows].reverse().find(r => r.month <= p.tripMonth);
  return { rows, fundEnd: rows.at(-1).fund, tripAt: atTrip ? atTrip.trip : trip, shortMonths: rows.filter(r => r.left < 0).length };
}

export const blankPlan = year => ({
  version: 1, year, goals: [], checkins: [], actions: [], changes: [],
  money: { spend: 0, loan: 0, loanFrom: 1, other: 0, fundMonthly: 0, fundAfterRaise: 0, raiseMonth: 0, raisePay: 0, tripMonth: 12, tripCost: 0 },
});
