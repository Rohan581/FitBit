import { useSyncExternalStore, useEffect } from 'react';
import { api } from '../api';
import { hydrate } from './yearPlan';

// One shared copy of the plan for every Goals page. Saves run one after another and
// show immediately; a failed save puts the previous version back and says so.
let state = { data: null, view: null, error: '', loading: false };
const subs = new Set();
function set(next) {
  state = { ...state, ...next };
  if (next.data) state.view = next.data.plan ? hydrate(next.data.plan, next.data.auto) : null;
  subs.forEach(f => f());
}
let queue = Promise.resolve();

export async function loadYear() {
  try { set({ data: await api.getYear(), error: '' }); } catch (e) { set({ error: e.message }); }
}

// change(plan) edits a copy of the plan, or returns a whole new one.
export function saveYear(change) {
  const run = async () => {
    const before = state.data;
    const copy = before.plan ? structuredClone(before.plan) : null;
    const plan = change(copy) || copy;
    set({ data: { ...before, plan }, error: '' });
    try {
      const { rev } = await api.saveYear(plan, before.rev);
      set({ data: { ...state.data, rev } });
      return true;
    } catch (e) {
      set({ data: before });
      const message = /another device/.test(e.message) ? e.message : `Not saved. ${e.message}`;
      if (/another device/.test(e.message)) await loadYear();
      set({ error: message });
      return false;
    }
  };
  queue = queue.then(run, run);
  return queue;
}

export function useYear() {
  const s = useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => state);
  useEffect(() => {
    queue.then(loadYear);
    const back = () => { if (document.visibilityState === 'visible') queue.then(loadYear); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);
  return s;
}
