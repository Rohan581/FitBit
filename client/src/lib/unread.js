import { useSyncExternalStore } from 'react';
import { api } from '../api';

// Unread count shared by the bell, the menu and the home-screen icon.
let count = 0;
const subs = new Set();
export function setUnread(n) {
  count = n;
  subs.forEach(f => f());
  if (navigator.setAppBadge) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
}
export const refreshUnread = () => api.getUnread().then(r => setUnread(r.unread)).catch(() => {});
export const useUnread = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => count);

// A server that lost this device (a reset, or one failed delivery) would stay silent
// while the browser still believes it is signed up. Sign up again on every start.
export async function keepDevice() {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || Notification.permission !== 'granted') return;
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) await api.subscribePush({ subscription: sub.toJSON() });
  } catch { /* push is a bonus, never block the app */ }
}
