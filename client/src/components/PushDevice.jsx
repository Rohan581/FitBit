// Turns push on or off for this browser, sends a test, and diagnoses problems.
import { useState, useEffect } from 'react';
import { api } from '../api';

export default function PushDevice() {
  const [pushState, setPushState] = useState({
    supported: false, subscribed: false, permissionDenied: false,
    vapid_configured: false, loading: true, error: null,
  });
  const [testResult, setTestResult] = useState(null);
  const [subEndpoint, setSubEndpoint] = useState(null);
  const [showDiag, setShowDiag] = useState(false);
  const [diag, setDiag] = useState(null);
  const [vapidKey, setVapidKey] = useState(null); // pre-fetched for iOS gesture safety

  // Pre-fetch VAPID key at mount so enableNotifications doesn't need async before requestPermission
  useEffect(() => {
    api.getVapidKey().then(r => setVapidKey(r.publicKey)).catch(() => {});
  }, []);

  useEffect(() => {
    async function check() {
      try {
        const hasServiceWorker = 'serviceWorker' in navigator;
        const hasPushManager = 'PushManager' in window;
        const hasNotification = typeof Notification !== 'undefined';

        if (!hasServiceWorker || !hasPushManager || !hasNotification) {
          setPushState(s => ({ ...s, supported: false, loading: false,
            error: `SW:${hasServiceWorker} Push:${hasPushManager} Notif:${hasNotification}` }));
          return;
        }

        const permState = Notification.permission;
        if (permState === 'denied') {
          setPushState(s => ({ ...s, supported: true, permissionDenied: true, loading: false }));
          return;
        }

        const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
        await reg.update().catch(() => {});
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          setSubEndpoint(sub.endpoint);
          const status = await api.getPushStatus(sub.endpoint);
          // The browser is signed up but the server forgot this device: sign up again.
          if (!status.subscribed) await api.subscribePush({ subscription: sub.toJSON() });
          setPushState({
            supported: true, subscribed: true, permissionDenied: false,
            vapid_configured: status.vapid_configured,
            loading: false, error: null,
          });
        } else {
          setPushState(s => ({ ...s, supported: true, loading: false }));
        }
      } catch (e) {
        setPushState(s => ({ ...s, supported: false, loading: false, error: e.message || 'Unknown error' }));
      }
    }
    check();
  }, []);

  // iOS-safe: no awaits before requestPermission. VAPID key is pre-fetched.
  async function enableNotifications() {
    try {
      setPushState(s => ({ ...s, error: null }));
      // 1. Request permission FIRST (must be synchronous from user gesture on iOS)
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setPushState(s => ({ ...s, permissionDenied: perm === 'denied' }));
        return;
      }
      // 2. Register SW (permission already granted, safe to await)
      const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
      await navigator.serviceWorker.ready;
      // 3. Use pre-fetched VAPID key
      const key = vapidKey || (await api.getVapidKey()).publicKey;
      if (!key) throw new Error('The server has no push key. Restart the app and try again.');
      // A sign-up made with an older key cannot be reused.
      const old = await reg.pushManager.getSubscription();
      if (old) await old.unsubscribe();
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key),
      });
      setSubEndpoint(sub.endpoint);
      await api.subscribePush({
        subscription: sub.toJSON(),
      });
      setPushState(s => ({
        ...s, subscribed: true, permissionDenied: false, vapid_configured: true,
      }));
    } catch (e) {
      if (typeof Notification !== 'undefined' && Notification.permission === 'denied') {
        setPushState(s => ({ ...s, permissionDenied: true }));
      } else {
        setPushState(s => ({ ...s, error: e.message || 'Enable failed' }));
      }
    }
  }

  async function disableNotifications() {
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        await api.unsubscribePush({ endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setSubEndpoint(null);
      setPushState(s => ({ ...s, subscribed: false }));
    } catch { /* silent */ }
  }

  async function handleTestPush() {
    if (!subEndpoint) {
      setTestResult('No subscription endpoint — try disabling and re-enabling');
      setTimeout(() => setTestResult(null), 5000);
      return;
    }
    setTestResult('sending');
    try {
      await api.testPush(subEndpoint);
      setTestResult('sent');
      setTimeout(() => setTestResult(null), 4000);
    } catch (e) {
      setTestResult(e.message || 'Send failed');
      setTimeout(() => setTestResult(null), 8000);
    }
  }

  async function runDiagnostics() {
    const results = {};

    // 1. HTTPS or localhost
    results.https = location.protocol === 'https:' || location.hostname === 'localhost';

    // 2. Standalone (home screen) mode
    results.standalone = window.matchMedia('(display-mode: standalone)').matches
      || navigator.standalone === true;

    // 3. Service Worker API
    results.swApi = 'serviceWorker' in navigator;

    // 4. SW registration
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      results.swRegistered = !!reg;
      if (reg) results.swState = reg.active ? 'active' : reg.waiting ? 'waiting' : reg.installing ? 'installing' : 'none';
    } catch { results.swRegistered = false; }

    // 5. Notification API available
    results.notifApi = typeof Notification !== 'undefined';
    results.notifPerm = results.notifApi ? Notification.permission : 'n/a';

    // 6. PushManager API
    results.pushApi = 'PushManager' in window;

    // 7. Push subscription
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      results.pushSub = !!sub;
      if (sub) results.pushEndpoint = sub.endpoint.slice(0, 60) + '...';
    } catch { results.pushSub = false; }

    // 8. VAPID key from server
    try {
      const { publicKey } = await api.getVapidKey();
      results.vapidKey = !!publicKey;
    } catch { results.vapidKey = false; }

    // 9. Scheduler status
    try {
      const sched = await api.getSchedulerStatus();
      results.schedulerLastRun = sched.last_run || 'never';
      results.vapidServer = sched.vapid_configured;
    } catch { results.schedulerLastRun = 'error'; results.vapidServer = false; }

    setDiag(results);
  }

  if (pushState.loading) {
    return (
      <div className="bg-card rounded-card p-4 space-y-3">
        <h2 className="text-sm font-semibold text-tx">This device</h2>
        <p className="text-xs text-tx-3">Checking push support...</p>
      </div>
    );
  }

  const statusLabel = !pushState.supported ? 'Not supported'
    : pushState.permissionDenied ? 'Blocked'
    : pushState.subscribed ? 'On'
    : 'Off';

  const statusColor = pushState.subscribed ? 'text-points' : 'text-tx-3';

  return (
    <div className="bg-card rounded-card p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-tx">This device</h2>
        <span className={`text-[11px] font-semibold ${statusColor}`}>{statusLabel}</span>
      </div>
      {pushState.subscribed && !pushState.vapid_configured && (
        <p className="text-xs text-danger">Server VAPID keys not configured — push will not deliver. Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY env vars.</p>
      )}
      {pushState.error && (
        <p className="text-xs text-tx-3">{pushState.error}</p>
      )}

      {!pushState.supported ? (
        <p className="text-xs text-tx-3">Push notifications are not supported in this browser.</p>
      ) : pushState.permissionDenied ? (
        <p className="text-xs text-tx-3">Notification permission was denied. Reset it in your browser/device settings to enable push.</p>
      ) : !pushState.subscribed ? (
        <>
          <button onClick={enableNotifications} className="text-sm text-points border border-points/30 bg-card rounded-card px-3 py-1.5 press-scale">
            Enable notifications
          </button>
          <p className="text-xs text-tx-3">On iOS, notifications only work when the app is added to your home screen. Tap the share button then &ldquo;Add to Home Screen&rdquo; first.</p>
        </>
      ) : (
        <>
          <div className="flex items-center gap-2 mt-1">
            <button
              onClick={handleTestPush}
              disabled={testResult === 'sending'}
              className="text-sm text-points border border-points/30 bg-card rounded-card px-3 py-1.5 press-scale disabled:opacity-40"
            >
              {testResult === 'sending' ? 'Sending...' : testResult === 'sent' ? 'Sent!' : 'Send test notification'}
            </button>
            {testResult && testResult !== 'sending' && testResult !== 'sent' && (
              <span className="text-xs text-danger">{testResult}</span>
            )}
          </div>

          <button onClick={disableNotifications} className="text-xs text-tx-3 mt-1 press-scale">
            Turn off on this device
          </button>
        </>
      )}

      {/* Diagnostics panel */}
      <button
        onClick={() => { setShowDiag(d => !d); if (!diag) runDiagnostics(); }}
        className="text-xs text-tx-3 mt-2 press-scale"
      >
        {showDiag ? 'Hide diagnostics' : 'Debug push notifications'}
      </button>

      {showDiag && (
        <div className="space-y-1 mt-1 text-[11px] font-mono">
          {!diag ? (
            <p className="text-tx-3">Running checks...</p>
          ) : (
            <>
              <DiagRow label="1. HTTPS / localhost" ok={diag.https} detail={location.protocol} />
              <DiagRow label="2. Standalone (home screen)" ok={diag.standalone} detail={diag.standalone ? 'yes' : 'open via home screen icon'} />
              <DiagRow label="3. ServiceWorker API" ok={diag.swApi} />
              <DiagRow label="4. SW registered" ok={diag.swRegistered} detail={diag.swState || ''} />
              <DiagRow label="5. Notification API" ok={diag.notifApi} detail={`perm: ${diag.notifPerm}`} />
              <DiagRow label="6. PushManager API" ok={diag.pushApi} />
              <DiagRow label="7. Push subscription" ok={diag.pushSub} detail={diag.pushEndpoint || 'none'} />
              <DiagRow label="8. VAPID key (server)" ok={diag.vapidKey} />
              <DiagRow label="9. Server VAPID configured" ok={diag.vapidServer} />
              <DiagRow label="10. Scheduler last run" ok={diag.schedulerLastRun !== 'never' && diag.schedulerLastRun !== 'error'} detail={diag.schedulerLastRun} />
              <button onClick={runDiagnostics} className="text-points press-scale mt-1">Re-run checks</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function DiagRow({ label, ok, detail }) {
  return (
    <div className="flex items-start gap-1.5">
      <span>{ok ? '\u2705' : '\u274C'}</span>
      <span className={ok ? 'text-tx-2' : 'text-danger'}>{label}</span>
      {detail && <span className="text-tx-3 ml-auto text-right truncate max-w-[140px]">{detail}</span>}
    </div>
  );
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
