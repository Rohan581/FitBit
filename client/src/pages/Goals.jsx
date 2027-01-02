import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { SidebarTrigger } from '../components/Sidebar';
import Sheet from '../components/Sheet';
import PaceChart from '../components/PaceChart';
import { useYear, saveYear } from '../lib/yearStore';
import {
  MONTHS, SOURCES, STATUS, addDays, blankPlan, capSummary, current, daysBetween, expectedAt, fmt, goalStatus, isAuto, latest,
  metricStatus, neededPace, nextNeed, nice, paceWords, project, putLog, recentPace, suggestions, ts, uid, upcoming, weekOf,
} from '../lib/yearPlan';

/* ── shared pieces ───────────────────────────────────── */

const INPUT = 'w-full h-11 px-3 rounded-[12px] border border-hair bg-card-2 text-tx text-[16px] outline-none focus:border-tx-3';
const PRIMARY = 'h-12 px-5 rounded-[12px] bg-tx text-page text-[15px] font-semibold press-scale disabled:opacity-40';
const SECOND = 'h-11 px-4 rounded-[12px] border border-hair bg-card text-tx text-[14px] font-medium press-scale';
const Card = ({ className = '', children }) => <div className={`bg-card rounded-card ${className}`}>{children}</div>;
const Num = ({ className = '', children }) => <span className={`font-num font-semibold ${className}`}>{children}</span>;
const H2 = ({ children, right }) => (
  <div className="flex justify-between items-baseline gap-3 px-1 mt-3">
    <h2 className="font-num text-[16px] font-semibold text-tx">{children}</h2>{right}
  </div>
);
const Field = ({ label, help, children }) => (
  <label className="block text-[13.5px] font-medium text-tx">{label}<span className="block mt-1.5 font-normal">{children}</span>
    {help && <span className="block text-[12.5px] text-tx-2 mt-1 font-normal leading-snug">{help}</span>}</label>
);

const LOOK = {
  behind: ['var(--danger)', '▲'], stale: ['var(--text)', '?'], pace: ['var(--points)', '●'], later: ['var(--text-2)', '○'], done: ['var(--points)', '✓'],
};
function Status({ s }) {
  const [color, mark] = LOOK[s];
  return <span className="text-[12.5px] font-semibold whitespace-nowrap" style={{ color }}><span aria-hidden="true">{mark} </span>{STATUS[s]}</span>;
}

function Page({ title, lead, right, onOpenSidebar, back, children }) {
  return (
    <div className="px-4 pt-5 pb-8 max-w-lg mx-auto">
      {back && <Link to={back} className="inline-flex items-center h-11 text-[14px] text-tx-2 press-scale">‹ All goals</Link>}
      <div className="flex items-center justify-between min-h-[44px] mb-3 gap-3">
        <div className="flex items-center gap-2 min-w-0">
          {onOpenSidebar && <SidebarTrigger onClick={onOpenSidebar} />}
          <div className="min-w-0">
            <h1 className="font-num text-[22px] font-bold tracking-[-0.02em] leading-tight text-tx">{title}</h1>
            {lead && <p className="text-[13px] text-tx-2 mt-0.5">{lead}</p>}
          </div>
        </div>
        {right}
      </div>
      <div className="flex flex-col gap-3">{children}</div>
    </div>
  );
}

// Handles the three states every page shares: loading, no plan yet, ready.
function withPlan(title, Body) {
  return function GoalsPage(props) {
    const { data, view, error } = useYear();
    if (!data) return <Page title={title} onOpenSidebar={props.onOpenSidebar}><Card className={`p-4 text-[13.5px] ${error ? 'text-danger' : 'text-tx-2'}`}>{error || 'Loading…'}</Card></Page>;
    if (!view) return <Welcome {...props} today={data.today} error={error} />;
    return (
      <>
        {error && <p role="alert" className="mx-4 mt-4 p-3 rounded-[12px] bg-card text-[13.5px] text-danger max-w-lg sm:mx-auto">{error}</p>}
        <Body {...props} plan={view} raw={data.plan} today={data.today} auto={data.auto} money={data.money} />
      </>
    );
  };
}

function PlanImport({ replacing }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const file = useRef(null);
  async function use(t) {
    setErr('');
    let plan;
    try { plan = JSON.parse(t); } catch { setErr('That is not a plan file. It should be the .json file, or its full text.'); return; }
    if (!Array.isArray(plan?.goals)) { setErr('That file has no goals in it.'); return; }
    await saveYear(() => plan);
  }
  return (
    <Card className="p-4 flex flex-col gap-3">
      <h2 className="font-num text-[16px] font-semibold text-tx">Import a plan</h2>
      {replacing && <p className="text-[13px] text-tx-2">This replaces everything in Goals. Download the current plan first if you might want it back.</p>}
      <input ref={file} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-label="Plan file"
        onChange={async e => { const f = e.target.files[0]; if (f) await use(await f.text()); e.target.value = ''; }} />
      <button type="button" className={PRIMARY} onClick={() => file.current.click()}>Choose plan file</button>
      <Field label="Or paste its text">
        <textarea value={text} onChange={e => setText(e.target.value)} rows={3} className={`${INPUT} h-auto py-2 !text-[16px]`} />
      </Field>
      {text.trim() && <button type="button" className={SECOND} onClick={() => use(text)}>Import pasted plan</button>}
      {err && <p role="alert" className="text-[13px] text-danger">{err}</p>}
    </Card>
  );
}

function Welcome({ onOpenSidebar, today, error }) {
  const year = Number(today.slice(0, 4));
  return (
    <Page title="Goals" onOpenSidebar={onOpenSidebar}>
      <div className="rounded-card p-5" style={{ background: 'var(--goals-dim)' }}>
        <h2 className="font-num text-[24px] leading-[1.15] font-bold tracking-[-0.02em] text-tx">Five minutes every Sunday</h2>
        <p className="text-[14px] text-goals-ink mt-2 leading-snug">See what slipped, log the few numbers the app can't read itself, and choose three things for the week. Weight, waist, spending and savings fill in on their own.</p>
      </div>
      {error && <p role="alert" className="text-[13px] text-danger px-1">{error}</p>}
      <PlanImport />
      <button type="button" className={SECOND} onClick={() => saveYear(() => blankPlan(year))}>Start an empty {year} plan</button>
    </Page>
  );
}

/* ── this week ───────────────────────────────────────── */

function YearStrip({ plan, week }) {
  const done = new Set(plan.checkins.map(c => c.week));
  return (
    <div>
      <div className="grid gap-[5px]" style={{ gridTemplateColumns: 'repeat(26, 1fr)' }} role="img"
        aria-label={`${done.size} weekly check-ins done. This is week ${week} of 52.`}>
        {Array.from({ length: 52 }, (_, i) => i + 1).map(w => (
          <span key={w} className="aspect-square rounded-full" style={
            done.has(w) ? { background: 'var(--goals)', boxShadow: w === week ? '0 0 0 2px var(--goals-dim), 0 0 0 4px var(--goals)' : 'none' }
              : w === week ? { border: '2.5px solid var(--goals)' }
                : w < week ? { background: 'var(--hair)' } : { border: '1px solid var(--text-3)', opacity: 0.55 }} />
        ))}
      </div>
      <p className="text-[12.5px] text-goals-ink mt-2">{done.size ? `${done.size} of ${week} weekly check-ins done` : 'Each dot is a week. Filled means you checked in.'}</p>
    </div>
  );
}

function Actions({ plan }) {
  const [text, setText] = useState('');
  const open = plan.actions.filter(a => !a.done).length;
  function add(e) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setText('');
    saveYear(p => { p.actions.push({ id: uid(), text: t, done: false }); });
  }
  return (
    <Card className="px-4 py-2">
      {plan.actions.length === 0 && <p className="py-3 text-[13.5px] text-tx-2">Nothing picked yet. A check-in suggests some from your goals.</p>}
      {plan.actions.map(a => (
        <div key={a.id} className="flex items-center border-b border-hair">
          <label className="flex items-center gap-3 flex-1 min-h-[48px] py-2 cursor-pointer">
            <input type="checkbox" checked={a.done} className="w-5 h-5 flex-shrink-0" style={{ accentColor: 'var(--goals)' }}
              onChange={() => saveYear(p => { const x = p.actions.find(y => y.id === a.id); if (x) x.done = !x.done; })} />
            <span className={`text-[14.5px] leading-snug ${a.done ? 'line-through text-tx-2' : 'text-tx'}`}>{a.text}</span>
          </label>
          <button type="button" aria-label={`Remove: ${a.text}`} className="w-11 h-11 text-tx-3 text-[18px] press-scale"
            onClick={() => saveYear(p => { p.actions = p.actions.filter(y => y.id !== a.id); })}>×</button>
        </div>
      ))}
      <form onSubmit={add} className="flex gap-2 py-2.5">
        <input value={text} onChange={e => setText(e.target.value)} aria-label="Add something for this week" maxLength={160}
          placeholder={open >= 3 ? 'Three is usually enough' : 'Add something'} className={INPUT} />
        <button type="submit" className={SECOND}>Add</button>
      </form>
    </Card>
  );
}

const ORDER = { behind: 0, stale: 1, pace: 2, later: 3, done: 4 };

function WeekBody({ plan, today, onOpenSidebar }) {
  const [params, setParams] = useSearchParams();
  const [checking, setChecking] = useState(params.get('checkin') === '1');
  const week = weekOf(today, plan.year);
  const mine = plan.checkins.find(c => c.week === week);
  const rows = plan.goals.map(g => ({ g, s: goalStatus(g, today) })).sort((a, b) => ORDER[a.s] - ORDER[b.s]);
  const count = s => rows.filter(r => r.s === s).length;
  const tally = [['pace', 'on pace'], ['behind', 'behind'], ['stale', 'need a number'], ['later', 'not started'], ['done', 'done']].filter(([s]) => count(s));
  const soon = upcoming(plan, today, 45).slice(0, 4);
  const past = [...plan.checkins].filter(c => c.note).sort((a, b) => b.week - a.week).slice(0, 5);
  const close = () => { setChecking(false); if (params.get('checkin')) setParams({}, { replace: true }); };

  return (
    <Page title={`Goals ${plan.year}`} onOpenSidebar={onOpenSidebar}>
      <div className="rounded-card p-5 flex flex-col gap-4" style={{ background: 'var(--goals-dim)' }}>
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-[13px] text-goals-ink">Week</p>
            <p className="leading-none"><Num className="text-[52px] !font-bold tracking-[-0.04em] text-tx">{week}</Num><span className="font-num text-[15px] text-goals-ink ml-1.5">of 52</span></p>
          </div>
          <p className="text-[13.5px] text-tx text-right leading-snug">{tally.map(([s, t]) => <span key={s} className="block"><Num>{count(s)}</Num> {t}</span>)}</p>
        </div>
        <YearStrip plan={plan} week={week} />
        <button type="button" className={PRIMARY} onClick={() => setChecking(true)}>{mine ? "Edit this week's check-in" : 'Start check-in'}</button>
      </div>

      <H2>This week</H2>
      <Actions plan={plan} />

      <H2 right={<Link to="/goals/all" className="text-[13px] text-tx-2 underline underline-offset-2">Edit goals</Link>}>How it's going</H2>
      <Card className="px-4">
        {rows.length === 0 && <p className="py-4 text-[13.5px] text-tx-2">No goals yet. Add your first from Goals.</p>}
        {rows.map(({ g, s }, i) => (
          <Link key={g.id} to={`/goals/all/${g.id}`} className={`block py-3 press-scale ${i < rows.length - 1 ? 'border-b border-hair' : ''}`}>
            <span className="flex items-baseline justify-between gap-3">
              <span className="text-[14.5px] font-semibold text-tx leading-snug">{g.title}</span><Status s={s} />
            </span>
            <span className="block text-[13px] text-tx-2 mt-0.5 leading-snug">{nextNeed(g, today)}</span>
          </Link>
        ))}
      </Card>

      {soon.length > 0 && <>
        <H2>Coming up</H2>
        <Card className="px-4 py-1">{soon.map(x => <Milestone key={x.id} x={x} goalId={x.goal.id} today={today} />)}</Card>
      </>}

      {past.length > 0 && <>
        <H2>What got in the way</H2>
        <Card className="px-4 py-1">
          {past.map((c, i) => <p key={c.week} className={`py-3 text-[13.5px] text-tx leading-snug ${i < past.length - 1 ? 'border-b border-hair' : ''}`}><span className="text-tx-2">Week {c.week}. </span>{c.note}</p>)}
        </Card>
      </>}
      {checking && <CheckIn plan={plan} today={today} week={week} mine={mine} onClose={close} />}
    </Page>
  );
}
export const GoalsWeek = withPlan('Goals', WeekBody);

function Milestone({ x, goalId, today }) {
  const late = !x.done && x.due < today;
  return (
    <label className="flex gap-3 items-start py-3 border-b border-hair last:border-0 cursor-pointer">
      <input type="checkbox" checked={!!x.done} className="w-5 h-5 mt-0.5 flex-shrink-0" style={{ accentColor: 'var(--goals)' }}
        onChange={() => saveYear(p => { const m = p.goals.find(g => g.id === goalId)?.milestones.find(y => y.id === x.id); if (m) m.done = m.done ? null : today; })} />
      <span className="min-w-0">
        <span className={`block text-[14px] leading-snug ${x.done ? 'line-through text-tx-2' : 'text-tx'}`}>{x.text}</span>
        <span className={`block text-[12.5px] ${late ? 'text-danger font-semibold' : 'text-tx-2'}`}>{x.done ? `Done ${nice(x.done)}` : late ? `Was due ${nice(x.due)}` : `By ${nice(x.due)}`}</span>
      </span>
    </label>
  );
}

function CheckIn({ plan, today, week, mine, onClose }) {
  const all = plan.goals.flatMap(g => g.metrics.map(m => ({ g, m })));
  const typed = all.filter(({ m }) => !isAuto(m) && m.kind !== 'cap' && metricStatus(m, today) !== 'done' && today >= m.from);
  const live = all.filter(({ m }) => isAuto(m) && latest(m));
  const [vals, setVals] = useState({});
  const [note, setNote] = useState(mine?.note || '');
  const carried = plan.actions.filter(a => !a.done);
  const [acts, setActs] = useState(() => [0, 1, 2].map(i => carried[i]?.text || ''));
  const [busy, setBusy] = useState(false);
  const ideas = suggestions(plan, today).filter(t => !acts.includes(t));

  async function save() {
    setBusy(true);
    const ok = await saveYear(p => {
      for (const { m } of typed) {
        const v = parseFloat(vals[m.id]);
        if (!Number.isFinite(v)) continue;
        putLog(p.goals.flatMap(g => g.metrics).find(x => x.id === m.id), today, v);
      }
      const keep = acts.map(t => t.trim()).filter(Boolean);
      // Anything beyond the first three unfinished items stays on the list rather than vanishing.
      p.actions = [...keep.map(t => carried.find(a => a.text === t) || { id: uid(), text: t, done: false }), ...carried.slice(3)];
      p.checkins = [...p.checkins.filter(c => c.week !== week), {
        week, d: today, note: note.trim(), finished: (mine?.finished || 0) + plan.actions.filter(a => a.done).length,
      }].sort((a, b) => a.week - b.week);
    });
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Sheet open onClose={onClose} title={`Week ${week} check-in`} height="full"
      footer={<button type="button" onClick={save} disabled={busy} className={`${PRIMARY} w-full`}>{busy ? 'Saving…' : 'Save check-in'}</button>}>
      <div className="px-5 pb-5 flex flex-col gap-6">
        <section>
          <h3 className="font-num text-[15px] font-semibold text-tx mb-1">Any new numbers?</h3>
          <p className="text-[13px] text-tx-2 mb-2">Leave a box empty if nothing changed.</p>
          {typed.map(({ m }) => (
            <label key={m.id} className="flex items-center justify-between gap-3 py-2 border-b border-hair">
              <span className="text-[14px] text-tx leading-snug">{m.label}<span className="block text-[12.5px] text-tx-2">Last: {fmt(current(m), m.unit)}</span></span>
              <input type="number" inputMode="decimal" step="any" value={vals[m.id] ?? ''} onChange={e => setVals({ ...vals, [m.id]: e.target.value })} className={`${INPUT} !w-28 font-num`} />
            </label>
          ))}
          {typed.length === 0 && <p className="text-[13.5px] text-tx">Nothing to type this week.</p>}
          {live.length > 0 && (
            <div className="mt-3 rounded-[12px] p-3 text-[13px] text-goals-ink leading-relaxed" style={{ background: 'var(--goals-dim)' }}>
              Already filled in: {live.map(({ m }) => `${m.label.toLowerCase()} ${m.kind === 'cap' ? `${fmt(latest(m).v, '₹')} (${MONTHS[+latest(m).d.slice(5) - 1]})` : fmt(current(m), m.unit)}`).join(', ')}.
            </div>
          )}
        </section>
        <section>
          <Field label="What got in the way this week?"><textarea rows={2} value={note} maxLength={400} onChange={e => setNote(e.target.value)} className={`${INPUT} h-auto py-2`} /></Field>
        </section>
        <section>
          <h3 className="font-num text-[15px] font-semibold text-tx mb-2">Three things for the week ahead</h3>
          <div className="flex flex-col gap-2">
            {acts.map((t, i) => <input key={i} aria-label={`Thing ${i + 1}`} value={t} maxLength={160} onChange={e => setActs(acts.map((x, j) => (j === i ? e.target.value : x)))} className={INPUT} />)}
          </div>
          {ideas.length > 0 && acts.some(t => !t) && (
            <div className="mt-3">
              <p className="text-[13px] text-tx-2 mb-2">Your goals suggest</p>
              <div className="flex flex-col gap-2">
                {ideas.map(t => <button key={t} type="button" onClick={() => { const i = acts.findIndex(x => !x); if (i >= 0) setActs(acts.map((x, j) => (j === i ? t : x))); }}
                  className="text-left min-h-[44px] px-3 py-2 rounded-[12px] border border-hair text-[13.5px] text-tx leading-snug press-scale">{t}</button>)}
              </div>
            </div>
          )}
        </section>
      </div>
    </Sheet>
  );
}

/* ── all goals ───────────────────────────────────────── */

function ListBody({ plan, raw, today }) {
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  function download() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(raw, null, 1)], { type: 'application/json' }));
    a.download = `goals-${plan.year}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <Page title="All goals" right={<button type="button" className={SECOND} onClick={() => setAdding(true)}>Add goal</button>}>
      {plan.goals.map(g => (
        <Link key={g.id} to={`/goals/all/${g.id}`} className="bg-card rounded-card p-4 block press-scale">
          <span className="flex items-baseline justify-between gap-3"><span className="text-[15px] font-semibold text-tx leading-snug">{g.title}</span><Status s={goalStatus(g, today)} /></span>
          {g.metrics.filter(m => m.kind !== 'cap').map(m => {
            const pct = Math.max(0, Math.min(1, (current(m) - m.start) / (m.target - m.start || 1)));
            return (
              <span key={m.id} className="block mt-2.5">
                <span className="flex justify-between text-[13px] text-tx-2"><span>{m.label}</span><span className="font-num">{m.kind === 'count' ? `${fmt(current(m))} of ${fmt(m.target)}` : `${fmt(current(m), m.unit)}, target ${fmt(m.target, m.unit)}`}</span></span>
                <span className="block relative h-1.5 rounded-full bg-card-2 mt-1">
                  <span className="block h-1.5 rounded-full" style={{ width: `${pct * 100}%`, background: 'var(--goals)' }} />
                  {today > m.from && <span className="absolute -top-0.5 w-0.5 h-2.5 bg-tx" style={{ left: `calc(${(expectedAt(m, today) - m.start) / (m.target - m.start || 1) * 100}% - 1px)` }} />}
                </span>
              </span>
            );
          })}
          {g.metrics.filter(m => m.kind === 'cap').map(m => { const c = capSummary(m, today); return <span key={m.id} className="block text-[13px] text-tx-2 mt-2">{c.won} of {m.target} months won, {Math.max(0, c.missesLeft)} misses left</span>; })}
          {g.milestones.length > 0 && <span className="block text-[13px] text-tx-2 mt-2">{g.milestones.filter(x => x.done).length} of {g.milestones.length} steps done</span>}
        </Link>
      ))}
      {plan.goals.some(g => g.metrics.some(m => m.kind !== 'cap')) && <p className="text-[12.5px] text-tx-2 px-1">The thin mark on each bar is where a steady pace would have you today.</p>}
      {plan.changes.length > 0 && <>
        <H2>Changes you made</H2>
        <Card className="px-4 py-1">{[...plan.changes].reverse().slice(0, 12).map((c, i) => <p key={i} className="py-3 text-[13.5px] text-tx leading-snug border-b border-hair last:border-0"><span className="text-tx-2">{nice(c.d)}, {c.goal}. </span>{c.what} {c.why}</p>)}</Card>
      </>}
      <div className="flex gap-2 mt-3">
        <button type="button" className={SECOND} onClick={download}>Download plan</button>
        <button type="button" className={SECOND} onClick={() => setImporting(!importing)}>Import plan</button>
      </div>
      {importing && <PlanImport replacing />}
      {adding && <EditGoal plan={plan} today={today} onClose={id => { setAdding(false); if (id) navigate(`/goals/all/${id}`); }} />}
    </Page>
  );
}
export const GoalsList = withPlan('All goals', ListBody);

/* ── one goal ────────────────────────────────────────── */

function CapMetric({ m, today }) {
  const c = capSummary(m, today);
  const [edit, setEdit] = useState(null);
  const auto = isAuto(m);
  const style = { won: { background: 'var(--points)', color: 'var(--on-accent)' }, lost: { boxShadow: 'inset 0 0 0 2px var(--danger)' }, missing: { boxShadow: 'inset 0 0 0 1.5px var(--text-3)' }, open: { background: 'var(--card-2)' } };
  const word = { won: 'Won', lost: 'Over', missing: 'No data', open: '' };
  return (
    <Card className="p-4">
      <div className="flex justify-between items-baseline gap-3"><h2 className="font-num text-[15px] font-semibold text-tx">{m.label}</h2><Status s={metricStatus(m, today)} /></div>
      <p className="text-[13.5px] text-tx-2 mt-1">{c.won} of {m.target} months won. {c.missesLeft >= 0 ? `You can miss ${c.missesLeft} more.` : 'Too many misses to reach it this year.'}</p>
      <div className="grid grid-cols-4 gap-2 mt-3">
        {c.cells.map(x => {
          const body = <><span className="block text-[13px] font-semibold">{x.name}</span><span className="block font-num text-[12.5px]">{x.v == null ? ' ' : `${Math.round(x.v / 1000)}k`}</span><span className="block text-[11.5px]">{x.key === today.slice(0, 7) && x.state !== 'lost' ? 'So far' : word[x.state] || ' '}</span></>;
          return auto ? <div key={x.key} className="rounded-[10px] py-2 text-center text-tx" style={style[x.state]}>{body}</div>
            : <button key={x.key} type="button" onClick={() => setEdit(x.key)} className="rounded-[10px] py-2 text-center text-tx press-scale" style={style[x.state]}>{body}</button>;
        })}
      </div>
      <p className="text-[12.5px] text-tx-2 mt-3 leading-snug">Limit {fmt(m.limit, '₹')}{m.extra ? `, plus ${fmt(m.extra, '₹')} for ${m.extraLabel || 'a fixed cost'} from ${MONTHS[+m.extraFrom.slice(5) - 1]}` : ''}.{auto ? ' Spending comes from Money, with rent included and reimbursements taken off.' : ' Tap a month to enter its spending.'}</p>
      {edit && <AddNumber m={m} day={edit} onDone={() => setEdit(null)} />}
    </Card>
  );
}

function AddNumber({ m, day, onDone }) {
  const [v, setV] = useState('');
  const [d, setD] = useState(day);
  const month = m.kind === 'cap';
  return (
    <form className="flex gap-2 items-end mt-3" onSubmit={async e => {
      e.preventDefault();
      const n = parseFloat(v);
      if (!Number.isFinite(n)) return;
      if (await saveYear(p => putLog(p.goals.flatMap(g => g.metrics).find(x => x.id === m.id), d, n))) { setV(''); onDone?.(); }
    }}>
      <Field label={month ? `Spent in ${MONTHS[+day.slice(5) - 1]}` : `New number${m.unit ? ` (${m.unit})` : ''}`}><input type="number" inputMode="decimal" step="any" required value={v} onChange={e => setV(e.target.value)} className={`${INPUT} font-num`} /></Field>
      {!month && <Field label="Date"><input type="date" required value={d} max={day} onChange={e => setD(e.target.value)} className={INPUT} /></Field>}
      <button type="submit" className={SECOND}>Add</button>
    </form>
  );
}

function LineMetric({ m, today }) {
  const s = metricStatus(m, today);
  const need = neededPace(m, today), got = recentPace(m);
  const pts = m.log.filter(e => e.d <= m.by);
  const shown = pts.length ? pts : [{ d: m.from, v: m.start }];
  const first = ts(shown[0].d < m.from ? shown[0].d : m.from), last = ts(m.by);
  const ticks = [0, 0.5, 1].map(f => first + (last - first) * f).map(t => ({ x: t, label: nice(new Date(t).toISOString().slice(0, 10)) }));
  const short = v => (m.unit === '₹' ? (v >= 100000 ? `₹${(v / 100000).toFixed(1)}L` : `₹${Math.round(v / 1000)}k`) : fmt(v));
  return (
    <Card className="p-4">
      <div className="flex justify-between items-baseline gap-3"><h2 className="font-num text-[15px] font-semibold text-tx">{m.label}</h2><Status s={s} /></div>
      <p className="mt-1"><Num className="text-[30px] !font-bold tracking-[-0.03em] text-tx">{fmt(current(m), m.unit)}</Num> <span className="text-[13.5px] text-tx-2">aiming for {fmt(m.target, m.unit)} by {nice(m.by)}</span></p>
      {m.kind === 'count' ? (
        <div className="flex flex-wrap gap-1.5 my-3" role="img" aria-label={`${current(m)} of ${m.target}`}>
          {m.target <= 40 && Array.from({ length: m.target }, (_, i) => <span key={i} className="w-5 h-5 rounded-[6px]" style={i < current(m) ? { background: 'var(--goals)' } : { border: '1.5px solid var(--text-3)' }} />)}
        </div>
      ) : (
        <div className="mt-2">
          <PaceChart label={`${m.label} over time against a steady pace to the target`} format={short} xTicks={ticks}
            xLabel={t => nice(new Date(t).toISOString().slice(0, 10))}
            series={[
              { name: 'Steady pace', color: 'var(--text-3)', dashed: true, points: [{ x: ts(m.from), y: m.start }, { x: ts(m.by), y: m.target }] },
              { name: 'You', color: 'var(--goals)', points: shown.map(e => ({ x: ts(e.d), y: e.v })) },
            ]} />
        </div>
      )}
      {m.kind === 'line' && s !== 'done' && need != null && (
        <p className="text-[13.5px] text-tx mt-2 leading-snug">Needed: {paceWords(need, m.unit)}.{got != null && ` Last four weeks: ${paceWords(got, m.unit)}.`}</p>
      )}
      {isAuto(m) ? <p className="text-[12.5px] text-tx-2 mt-2">Updates by itself. {SOURCES[m.source]}{['weight', 'waist'].includes(m.source) ? ', as a 7-day average' : ''}.</p> : (
        <>
          {m.kind === 'count' && <button type="button" className={SECOND} onClick={() => saveYear(p => putLog(p.goals.flatMap(g => g.metrics).find(x => x.id === m.id), today, current(m) + 1))}>Add one</button>}
          <AddNumber m={m} day={today} />
          {m.typed?.length > 0 && (
            <details className="mt-3">
              <summary className="text-[13px] text-tx-2 min-h-[32px] cursor-pointer">Numbers you entered ({m.typed.length})</summary>
              {[...m.typed].reverse().map(e => (
                <div key={e.d} className="flex items-center justify-between border-b border-hair text-[13.5px] text-tx">
                  <span>{nice(e.d)}</span><span className="flex items-center"><Num>{fmt(e.v, m.unit)}</Num>
                    <button type="button" aria-label={`Delete ${fmt(e.v, m.unit)} on ${nice(e.d)}`} className="w-11 h-11 text-tx-3 text-[18px]" onClick={() => saveYear(p => { const x = p.goals.flatMap(g => g.metrics).find(y => y.id === m.id); x.log = x.log.filter(y => y.d !== e.d); })}>×</button></span>
                </div>
              ))}
            </details>
          )}
        </>
      )}
    </Card>
  );
}

function DetailBody({ plan, today }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const g = plan.goals.find(x => x.id === id);
  if (!g) return <Page title="Goal not found" back="/goals/all"><Card className="p-4 text-[13.5px] text-tx-2">It may have been deleted.</Card></Page>;
  return (
    <Page title={g.title} lead={g.why} back="/goals/all" right={<button type="button" className={SECOND} onClick={() => setEditing(true)}>Edit</button>}>
      {g.metrics.map(m => (m.kind === 'cap' ? <CapMetric key={m.id} m={m} today={today} /> : <LineMetric key={m.id} m={m} today={today} />))}
      {g.milestones.length > 0 && <>
        <H2>Steps</H2>
        <Card className="px-4 py-1">{[...g.milestones].sort((a, b) => a.due.localeCompare(b.due)).map(x => <Milestone key={x.id} x={x} goalId={g.id} today={today} />)}</Card>
      </>}
      {editing && <EditGoal plan={plan} goal={g} today={today} onClose={gone => { setEditing(false); if (gone === 'deleted') navigate('/goals/all'); }} />}
    </Page>
  );
}
export const GoalDetail = withPlan('Goal', DetailBody);

// The parts of a goal that count as moving the goalposts.
const posts = g => JSON.stringify(g.metrics.map(m => [m.id, m.target, m.by, m.limit]));

function EditGoal({ plan, goal, today, onClose }) {
  const end = `${plan.year}-12-31`;
  const [g, setG] = useState(() => goal
    ? structuredClone({ ...goal, metrics: goal.metrics.map(({ typed, ...m }) => ({ ...m, log: typed || m.log })) })
    : { id: uid(), title: '', why: '', metrics: [], milestones: [] });
  const [why, setWhy] = useState('');
  const [err, setErr] = useState('');
  const [sure, setSure] = useState(false);
  const moved = goal && posts(g) !== posts(goal);
  const setM = (id, k, v) => setG({ ...g, metrics: g.metrics.map(m => (m.id === id ? { ...m, [k]: v } : m)) });
  const setX = (id, k, v) => setG({ ...g, milestones: g.milestones.map(m => (m.id === id ? { ...m, [k]: v } : m)) });
  const num = (id, k, v) => setM(id, k, v === '' ? '' : Number(v));

  async function save() {
    if (!g.title.trim()) return setErr('Give the goal a name.');
    if (g.metrics.some(m => !m.label.trim() || [m.start, m.target, ...(m.kind === 'cap' ? [m.limit] : [])].some(v => typeof v !== 'number' || Number.isNaN(v)))) return setErr('Fill in every box for each number.');
    if (g.metrics.some(m => m.kind !== 'cap' && m.start === m.target)) return setErr('The target has to differ from the starting number.');
    if (g.metrics.some(m => m.from >= m.by)) return setErr('Each target date has to be after its start date.');
    if (g.milestones.some(x => !x.text.trim() || !x.due)) return setErr('Each step needs a description and a date.');
    if (moved && !why.trim()) return setErr('Add a line on why the target or date moved.');
    setErr('');
    const ok = await saveYear(p => {
      const i = p.goals.findIndex(x => x.id === g.id);
      if (i < 0) p.goals.push(g); else p.goals[i] = g;
      if (moved) p.changes.push({ d: today, goal: g.title, what: 'Target changed.', why: why.trim() });
    });
    if (ok) onClose(goal ? undefined : g.id); else setErr('Not saved. Check the message on the page and try again.');
  }
  async function remove() {
    if (!sure) return setSure(true);
    const ok = await saveYear(p => { p.goals = p.goals.filter(x => x.id !== g.id); p.changes.push({ d: today, goal: g.title, what: 'Goal dropped.', why: why.trim() }); });
    if (ok) onClose('deleted');
  }
  return (
    <Sheet open onClose={() => onClose()} title={goal ? 'Edit goal' : 'New goal'} height="full"
      footer={<>{err && <p role="alert" className="text-[13px] text-danger mb-2">{err}</p>}<button type="button" onClick={save} className={`${PRIMARY} w-full`}>Save goal</button></>}>
      <div className="px-5 pb-5 flex flex-col gap-4">
        <Field label="Goal"><input value={g.title} maxLength={120} onChange={e => setG({ ...g, title: e.target.value })} className={INPUT} /></Field>
        <Field label="Why it matters"><input value={g.why || ''} maxLength={200} onChange={e => setG({ ...g, why: e.target.value })} className={INPUT} /></Field>

        <h3 className="font-num text-[15px] font-semibold text-tx mt-2">Numbers to track</h3>
        {g.metrics.map(m => (
          <div key={m.id} className="rounded-[14px] border border-hair p-3 flex flex-col gap-3">
            <div className="flex gap-2 items-end">
              <div className="flex-1"><Field label="Name"><input value={m.label} maxLength={60} onChange={e => setM(m.id, 'label', e.target.value)} className={INPUT} /></Field></div>
              <button type="button" aria-label={`Remove ${m.label || 'this number'}`} className="w-11 h-11 text-tx-3 text-[18px]" onClick={() => setG({ ...g, metrics: g.metrics.filter(x => x.id !== m.id) })}>×</button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {m.kind === 'cap' ? <>
                <Field label="Monthly limit (₹)"><input type="number" value={m.limit} onChange={e => num(m.id, 'limit', e.target.value)} className={INPUT} /></Field>
                <Field label="Months to win"><input type="number" min="1" max="12" value={m.target} onChange={e => num(m.id, 'target', e.target.value)} className={INPUT} /></Field>
                <Field label="Fixed cost on top (₹)"><input type="number" value={m.extra || 0} onChange={e => num(m.id, 'extra', e.target.value)} className={INPUT} /></Field>
                <Field label="Starting in"><input type="month" value={m.extraFrom || `${plan.year}-01`} onChange={e => setM(m.id, 'extraFrom', e.target.value)} className={INPUT} /></Field>
              </> : <>
                <Field label="Starting from"><input type="number" step="any" value={m.start} onChange={e => num(m.id, 'start', e.target.value)} className={INPUT} /></Field>
                <Field label="Target"><input type="number" step="any" value={m.target} onChange={e => num(m.id, 'target', e.target.value)} className={INPUT} /></Field>
                <Field label="Start date"><input type="date" value={m.from} onChange={e => setM(m.id, 'from', e.target.value)} className={INPUT} /></Field>
                <Field label="Target date"><input type="date" value={m.by} onChange={e => setM(m.id, 'by', e.target.value)} className={INPUT} /></Field>
                <Field label="Unit"><input value={m.unit} maxLength={12} placeholder="km, kg, ₹" onChange={e => setM(m.id, 'unit', e.target.value)} className={INPUT} /></Field>
              </>}
              <Field label="Where it comes from">
                <select value={m.source || 'manual'} onChange={e => setM(m.id, 'source', e.target.value)} className={INPUT}>
                  {Object.entries(SOURCES).filter(([k]) => (m.kind === 'cap' ? ['manual', 'spend'].includes(k) : m.kind === 'count' ? k === 'manual' : k !== 'spend')).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                </select>
              </Field>
            </div>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          {[['line', 'Add a measurement'], ['count', 'Add a count'], ['cap', 'Add a monthly budget']].map(([kind, t]) => (
            <button key={kind} type="button" className={SECOND} onClick={() => setG({ ...g, metrics: [...g.metrics, {
              id: uid(), label: '', kind, unit: kind === 'cap' ? '₹' : '', start: 0, target: kind === 'cap' ? 9 : '', from: kind === 'cap' ? `${plan.year}-01-01` : today, by: end, source: kind === 'cap' ? 'spend' : 'manual', log: [], ...(kind === 'cap' ? { limit: '' } : {}),
            }] })}>{t}</button>
          ))}
        </div>

        <h3 className="font-num text-[15px] font-semibold text-tx mt-2">Steps with dates</h3>
        {g.milestones.map(x => (
          <div key={x.id} className="flex gap-2 items-start">
            <div className="flex-1 flex flex-col gap-2">
              <input aria-label="Step" value={x.text} maxLength={160} onChange={e => setX(x.id, 'text', e.target.value)} className={INPUT} />
              <input aria-label="Due date" type="date" value={x.due} onChange={e => setX(x.id, 'due', e.target.value)} className={INPUT} />
            </div>
            <button type="button" aria-label={`Remove step ${x.text}`} className="w-11 h-11 text-tx-3 text-[18px]" onClick={() => setG({ ...g, milestones: g.milestones.filter(y => y.id !== x.id) })}>×</button>
          </div>
        ))}
        <button type="button" className={`${SECOND} self-start`} onClick={() => setG({ ...g, milestones: [...g.milestones, { id: uid(), text: '', due: addDays(today, 14), done: null }] })}>Add a step</button>

        {goal && (moved || sure) && <Field label={sure ? 'Why are you dropping it? (optional)' : 'Why did the target move?'} help="Kept under All goals, so December-you can see what changed."><input value={why} maxLength={200} onChange={e => setWhy(e.target.value)} className={INPUT} /></Field>}
        {goal && <button type="button" onClick={remove} className="self-start h-11 text-[14px] text-danger font-medium press-scale">{sure ? 'Tap again to delete for good' : 'Drop this goal'}</button>}
      </div>
    </Sheet>
  );
}

/* ── calendar ────────────────────────────────────────── */

function CalendarBody({ plan, today }) {
  const thisMonth = useRef(null);
  useEffect(() => { if (Number(today.slice(5, 7)) > 2) thisMonth.current?.scrollIntoView({ block: 'start' }); }, []); // eslint-disable-line
  const items = plan.goals.flatMap(g => [
    ...g.milestones.map(x => ({ d: x.due, text: x.text, done: !!x.done, g })),
    ...g.metrics.filter(m => m.kind !== 'cap').map(m => ({ d: m.by, text: `${m.label}: ${fmt(m.target, m.unit)}`, done: metricStatus(m, today) === 'done', g })),
  ]).sort((a, b) => a.d.localeCompare(b.d));
  return (
    <Page title="Calendar" lead="Every step and target date">
      {MONTHS.map((name, i) => {
        const key = `${plan.year}-${String(i + 1).padStart(2, '0')}`;
        const rows = items.filter(x => x.d.startsWith(key));
        const now = key === today.slice(0, 7);
        return (
          <section key={key} ref={now ? thisMonth : null} className="scroll-mt-4">
            <h2 className={`font-num text-[15px] font-semibold px-1 mb-1.5 mt-2 ${key < today.slice(0, 7) ? 'text-tx-2' : 'text-tx'}`}>{name}{now && <span className="text-goals font-semibold"> (now)</span>}</h2>
            {rows.length === 0 ? <p className="text-[13px] text-tx-2 px-1">Nothing due</p> : (
              <Card className="px-4">
                {rows.map((x, j) => (
                  <Link key={j} to={`/goals/all/${x.g.id}`} className={`grid grid-cols-[30px_1fr] gap-2 py-3 ${j < rows.length - 1 ? 'border-b border-hair' : ''}`}>
                    <Num className="text-[16px] text-tx">{+x.d.slice(8)}</Num>
                    <span><span className={`block text-[14px] leading-snug ${x.done ? 'line-through text-tx-2' : 'text-tx'}`}>{x.text}</span>
                      <span className={`block text-[12.5px] ${!x.done && x.d < today ? 'text-danger font-semibold' : 'text-tx-2'}`}>{!x.done && x.d < today ? 'Overdue' : x.done ? 'Done' : x.g.title}</span></span>
                  </Link>
                ))}
              </Card>
            )}
          </section>
        );
      })}
    </Page>
  );
}
export const GoalsCalendar = withPlan('Calendar', CalendarBody);

/* ── what if ─────────────────────────────────────────── */

function Lever({ label, value, min, max, step, show, onChange, onDone }) {
  return (
    <label className="block py-2.5 border-b border-hair last:border-0">
      <span className="flex justify-between items-baseline gap-3 text-[13.5px] text-tx"><span>{label}</span><Num className="text-[15px] whitespace-nowrap">{show(value)}</Num></span>
      <input type="range" min={min} max={Math.max(max, value)} step={step} value={value} className="w-full h-9 block" style={{ accentColor: 'var(--goals)' }}
        onChange={e => onChange(Number(e.target.value))} onPointerUp={onDone} onKeyUp={onDone} onBlur={onDone} />
    </label>
  );
}

function WhatIfBody({ plan, raw, today, auto, money }) {
  const [p, setP] = useState(() => ({ ...raw.money, raisePay: raw.money.raisePay || money.salary, fundAfterRaise: raw.money.fundAfterRaise || raw.money.fundMonthly }));
  const dirty = JSON.stringify(p) !== JSON.stringify(raw.money);
  const next = Number(today.slice(5, 7)) + 1;
  const pick = (k, v) => setP(o => ({ ...o, [k]: v }));
  const last = k => auto[k]?.at(-1)?.v || 0;
  const done = () => { if (dirty) saveYear(x => { x.money = p; }); };
  const r = project({ ...p, pay: money.salary, fromMonth: next, fundNow: last('emergency'), tripNow: last('trip') }, plan.year);
  const rs = v => fmt(v, '₹');
  const mon = v => (v ? MONTHS[v - 1] : 'No raise');
  const gap = r.tripAt - p.tripCost;
  const thisYear = Number(today.slice(0, 4)) === plan.year;
  if (!thisYear || next > 12) return <Page title="What if"><Card className="p-4 text-[13.5px] text-tx-2">There are no months left in {plan.year} to plan.</Card></Page>;
  const tick = [r.rows[0], r.rows[Math.floor(r.rows.length / 2)], r.rows.at(-1)];
  const L = (key, label, min, max, step, show = rs) => <Lever key={key} label={label} value={p[key] || 0} min={min} max={max} step={step} show={show} onChange={v => pick(key, v)} onDone={done} />;
  return (
    <Page title="What if" lead="Move a slider to see what it costs you later">
      <div className="rounded-card p-5" style={{ background: 'var(--goals-dim)' }}>
        <p className="text-[18px] leading-snug font-semibold text-tx">Emergency fund ends {plan.year} at {rs(r.fundEnd)}.</p>
        <p className="text-[18px] leading-snug font-semibold text-tx mt-2">Trip fund holds {rs(r.tripAt)} by the end of {MONTHS[p.tripMonth - 1]}{p.tripCost ? <>, <span style={{ color: gap < 0 ? 'var(--danger)' : undefined }}>{rs(Math.abs(gap))} {gap < 0 ? 'short of' : 'more than'} the trip</span></> : ''}.</p>
        {!p.tripCost && <p className="text-[13.5px] text-goals-ink mt-2">Set the trip cost below to see if that covers it.</p>}
        {r.shortMonths > 0 && <p className="text-[13.5px] text-danger font-semibold mt-2">In {r.shortMonths} {r.shortMonths === 1 ? 'month' : 'months'} you would spend more than you earn.</p>}
      </div>
      <Card className="p-4">
        <PaceChart label="Projected emergency fund and trip fund by month" height={200}
          format={v => (Math.abs(v) >= 100000 ? `₹${(v / 100000).toFixed(1)}L` : `₹${Math.round(v / 1000)}k`)} xLabel={m => `End of ${MONTHS[m - 1]}`}
          xTicks={[...new Map(tick.map(t => [t.month, t])).values()].map(t => ({ x: t.month, label: t.name }))}
          series={[
            { name: 'Emergency fund', color: 'var(--money)', points: r.rows.map(x => ({ x: x.month, y: x.fund })) },
            { name: 'Trip fund', color: 'var(--cal)', points: r.rows.filter(x => x.month <= p.tripMonth).map(x => ({ x: x.month, y: x.trip })) },
          ]} />
      </Card>
      <H2>Each month</H2>
      <Card className="px-4 py-1">
        {L('spend', 'Spending, rent included', 40000, 180000, 1000)}
        {L('fundMonthly', 'Into the emergency fund', 0, 60000, 1000)}
        {L('other', 'Kept for other things', 0, 60000, 1000)}
        {L('loan', 'Car loan', 0, 40000, 1000)}
        {L('loanFrom', 'Car loan starts', 1, 12, 1, mon)}
      </Card>
      <H2>A raise</H2>
      <Card className="px-4 py-1">
        {L('raiseMonth', 'Starts in', 0, 12, 1, mon)}
        {p.raiseMonth > 0 && L('raisePay', 'New monthly pay, in hand', 100000, 350000, 2000)}
        {p.raiseMonth > 0 && L('fundAfterRaise', 'Into the emergency fund after that', 0, 80000, 1000)}
      </Card>
      <H2>The trip</H2>
      <Card className="px-4 py-1">
        {L('tripCost', 'What it will cost', 0, 600000, 5000, v => (v ? rs(v) : 'Not set'))}
        {L('tripMonth', 'Save until the end of', 1, 12, 1, v => MONTHS[v - 1])}
      </Card>
      <p className="text-[12.5px] text-tx-2 px-1 leading-snug">Starts from your Money balances today: {rs(last('emergency'))} emergency and {rs(last('trip'))} trip, with {rs(money.salary)} pay. Counts from {MONTHS[next - 1]}. Whatever is left each month goes to the trip fund. Interest is left out.</p>
    </Page>
  );
}
export const GoalsWhatIf = withPlan('What if', WhatIfBody);
