// Push devices: which browsers receive notifications. What gets sent, and when, is
// decided in lib/notify.js.
const express = require('express');
const router = express.Router();
const webpush = require('web-push');
const { getDB } = require('../db/database');
const notify = require('../lib/notify');

router.get('/vapid-key', (req, res) => res.json({ publicKey: notify.pushReady() ? notify.vapid().publicKey : '' }));

router.post('/subscribe', (req, res) => {
  const { subscription } = req.body || {};
  if (!subscription || !subscription.endpoint) return res.status(400).json({ error: 'Missing subscription' });
  const db = getDB();
  // Settings are read first so older per-device switches are carried over, not reset.
  notify.getSettings(db);
  db.prepare(`INSERT INTO push_subscriptions (endpoint, keys_json) VALUES (?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET keys_json = excluded.keys_json`).run(subscription.endpoint, JSON.stringify(subscription));
  res.json({ ok: true });
});

router.post('/unsubscribe', (req, res) => {
  const { endpoint } = req.body || {};
  if (endpoint) getDB().prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
  res.json({ ok: true });
});

router.get('/status', (req, res) => {
  const sub = getDB().prepare('SELECT id FROM push_subscriptions WHERE endpoint = ?').get(req.query.endpoint || '');
  res.json({ subscribed: !!sub, vapid_configured: notify.pushReady() });
});

// Sends to one device, so the result says whether that device works.
router.post('/test', async (req, res) => {
  const { endpoint } = req.body || {};
  if (!endpoint) return res.status(400).json({ error: 'Missing endpoint' });
  if (!notify.pushReady()) return res.status(500).json({ error: 'VAPID keys not configured on server' });
  const db = getDB();
  const sub = db.prepare('SELECT * FROM push_subscriptions WHERE endpoint = ?').get(endpoint);
  if (!sub) return res.status(404).json({ error: 'Subscription not found' });
  try {
    await webpush.sendNotification(JSON.parse(sub.keys_json), JSON.stringify({ title: 'Notifications work', body: 'This is what an alert looks like on this device.', url: '/notifications', badge: notify.unread(db) }));
    res.json({ ok: true });
  } catch (err) {
    if (err.statusCode === 410 || err.statusCode === 404) {
      db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(sub.id);
      return res.status(410).json({ error: 'This device was signed out of notifications. Turn them on again.' });
    }
    res.status(500).json({ error: err.message || 'Push send failed' });
  }
});

router.get('/scheduler-status', (req, res) => res.json({ last_run: notify.lastRun(), vapid_configured: notify.pushReady() }));

notify.start();
module.exports = router;
