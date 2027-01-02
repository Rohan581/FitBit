import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import PushDevice from '../components/PushDevice';
import { setUnread, useUnread } from '../lib/unread';

const COLOR = { Goals: 'var(--goals)', Money: 'var(--money)', Fitness: 'var(--points)', Cook: 'var(--cook)' };
const istDay = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const clock = t => new Date(t).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
function dayName(d) {
  const today = istDay(Date.now());
  if (d === today) return 'Today';
  if (d === istDay(Date.now() - 86400000)) return 'Yesterday';
  return new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function Head({ title, back, right }) {
  const navigate = useNavigate();
  return (
    <div className="mb-3">
      <button type="button" onClick={() => (back ? navigate(back) : window.history.length > 1 ? navigate(-1) : navigate('/'))} className="h-11 text-[14px] text-tx-2 press-scale">‹ Back</button>
      <div className="flex items-center justify-between gap-3 min-h-[44px]">
        <h1 className="font-num text-[22px] font-bold tracking-[-0.02em] text-tx">{title}</h1>{right}
      </div>
    </div>
  );
}

export function Notifications() {
  const navigate = useNavigate();
  const unread = useUnread();
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [area, setArea] = useState('All');
  const load = () => api.getNotifications().then(r => { setItems(r.items); setUnread(r.unread); setError(''); }).catch(e => setError(e.message));
  useEffect(() => {
    load();
    const back = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);

  function open(n) {
    if (!n.read_at) api.markRead({ ids: [n.id] }).then(r => setUnread(r.unread)).catch(() => {});
    navigate(n.url);
  }
  async function readAll() {
    try { const r = await api.markRead({ all: true }); setUnread(r.unread); await load(); } catch (e) { setError(e.message); }
  }
  const areas = ['All', ...new Set((items || []).map(n => n.area))];
  const shown = (items || []).filter(n => area === 'All' || n.area === area);
  const days = [...new Set(shown.map(n => istDay(n.created_at)))];

  return (
    <div className="px-4 pt-3 pb-8 max-w-lg mx-auto">
      <Head title="Notifications" right={<Link to="/notifications/settings" className="h-11 px-4 inline-flex items-center rounded-[12px] border border-hair bg-card text-tx text-[14px] font-medium press-scale">Settings</Link>} />
      {error && <p role="alert" className="bg-card rounded-card p-4 text-[13.5px] text-danger mb-3">{error}</p>}
      {!items && !error && <p className="bg-card rounded-card p-4 text-[13.5px] text-tx-2">Loading…</p>}
      {items && items.length === 0 && (
        <div className="bg-card rounded-card p-5">
          <p className="text-[15px] font-semibold text-tx">Nothing needs you</p>
          <p className="text-[13.5px] text-tx-2 mt-1 leading-snug">Alerts from Goals, Money, Fitness and Cook collect here, including any that were held back from your phone.</p>
        </div>
      )}
      {areas.length > 2 && (
        <div className="flex gap-2 overflow-x-auto mb-3">
          {areas.map(a => <button key={a} type="button" aria-pressed={area === a} onClick={() => setArea(a)}
            className={`h-10 px-3.5 rounded-full text-[13px] whitespace-nowrap press-scale ${area === a ? 'bg-tx text-page font-semibold' : 'bg-card text-tx border border-hair'}`}>{a}</button>)}
        </div>
      )}
      {days.map((d, i) => (
        <section key={d} className="mb-4">
          <div className="flex justify-between items-center px-1 mb-1.5 min-h-[32px]">
            <h2 className="text-[13px] text-tx-2">{dayName(d)}</h2>
            {i === 0 && unread > 0 && <button type="button" onClick={readAll} className="h-8 text-[13px] text-tx-2 underline underline-offset-2 press-scale">Mark all read</button>}
          </div>
          <div className="bg-card rounded-card px-4">
            {shown.filter(n => istDay(n.created_at) === d).map((n, j, all) => (
              <button key={n.id} type="button" onClick={() => open(n)} className={`w-full text-left py-3.5 flex gap-3 press-scale ${j < all.length - 1 ? 'border-b border-hair' : ''}`}>
                <span className="w-2.5 h-2.5 rounded-full mt-1.5 flex-shrink-0" style={n.read_at ? { border: '1.5px solid var(--text-3)' } : { background: COLOR[n.area] }} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className={`block text-[14.5px] leading-snug text-tx ${n.read_at ? '' : 'font-semibold'}`}>{n.title}{!n.read_at && <span className="sr-only"> (unread)</span>}</span>
                  <span className="block text-[13.5px] text-tx-2 leading-snug mt-0.5">{n.body}</span>
                  <span className="block text-[12.5px] text-tx-2 mt-1">{n.area}, {clock(n.created_at)}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function Switch({ label, help, on, onChange }) {
  return (
    <label className="flex items-center justify-between gap-4 py-3 border-b border-hair last:border-0 cursor-pointer min-h-[52px]">
      <span><span className="block text-[14.5px] text-tx">{label}</span>{help && <span className="block text-[12.5px] text-tx-2 leading-snug">{help}</span>}</span>
      <input type="checkbox" role="switch" checked={on} onChange={e => onChange(e.target.checked)} className="sr-only peer" />
      <span aria-hidden="true" className="w-11 h-[26px] rounded-full p-[3px] flex-shrink-0 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-tx" style={{ background: on ? 'var(--points)' : 'var(--text-3)' }}>
        <span className="block w-5 h-5 rounded-full bg-white transition-transform" style={{ transform: on ? 'translateX(18px)' : 'none' }} />
      </span>
    </label>
  );
}
const BOX = 'h-11 px-3 rounded-[12px] border border-hair bg-card-2 text-tx text-[16px] font-num outline-none focus:border-tx-3';
const Line = ({ label, help, children }) => (
  <label className="flex items-center justify-between gap-4 py-3 border-b border-hair last:border-0">
    <span><span className="block text-[14.5px] text-tx">{label}</span>{help && <span className="block text-[12.5px] text-tx-2 leading-snug">{help}</span>}</span>{children}
  </label>
);

export function NotificationSettings() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.getNotificationSettings().then(setData).catch(e => setError(e.message)); }, []);
  async function save(change) {
    const before = data;
    setData({ ...data, settings: { ...data.settings, ...change } });
    try { setData(await api.saveNotificationSettings(change)); setError(''); } catch (e) { setData(before); setError(`Not saved. ${e.message}`); }
  }
  const s = data?.settings;
  // Typed fields save when you leave them, so a half-typed number is never stored.
  const typed = key => ({ key: s[key], defaultValue: s[key], onBlur: e => { if (e.target.value && e.target.value !== String(s[key])) save({ [key]: e.target.value }); } });
  return (
    <div className="px-4 pt-3 pb-8 max-w-lg mx-auto">
      <Head title="Notification settings" back="/notifications" />
      <div className="flex flex-col gap-3">
        {error && <p role="alert" className="bg-card rounded-card p-4 text-[13.5px] text-danger">{error}</p>}
        <PushDevice />
        {s && <>
          <h2 className="font-num text-[16px] font-semibold text-tx px-1 mt-3">When it can interrupt you</h2>
          <div className="bg-card rounded-card px-4 py-1">
            <Line label="Quiet from"><input type="time" className={BOX} {...typed('quiet_from')} /></Line>
            <Line label="Quiet until" help="Alerts wait for the morning."><input type="time" className={BOX} {...typed('quiet_to')} /></Line>
            <Line label="Most in a day" help="The rest go to the list without a buzz. Check-in and food reminders always come through.">
              <select className={BOX} value={s.daily_limit} onChange={e => save({ daily_limit: Number(e.target.value) })}>{[1, 2, 3, 4, 5, 8, 20].map(n => <option key={n} value={n}>{n === 20 ? '20' : n}</option>)}</select>
            </Line>
            <Switch label="Hide amounts on the lock screen" help="Money alerts show the amount only inside the app." on={s.hide_amounts} onChange={v => save({ hide_amounts: v })} />
          </div>
          {data.groups.map(g => (
            <section key={g.area}>
              <h2 className="font-num text-[16px] font-semibold text-tx px-1 mt-3 mb-2">{g.area}</h2>
              <div className="bg-card rounded-card px-4 py-1">
                {g.rules.map(r => {
                  const on = !s.off.includes(r.key);
                  return (
                    <div key={r.key} className="border-b border-hair last:border-0">
                      <Switch label={r.label} help={r.help} on={on} onChange={v => save({ off: v ? s.off.filter(k => k !== r.key) : [...s.off, r.key] })} />
                      {on && r.key === 'food' && <Line label="Remind me at"><input type="time" className={BOX} {...typed('food_time')} /></Line>}
                      {on && r.key === 'large_payment' && <Line label="Large means (₹)"><input type="number" inputMode="numeric" min="100" className={`${BOX} w-28`} {...typed('large_amount')} /></Line>}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </>}
      </div>
    </div>
  );
}
