const express = require('express');
const router = express.Router();
const { getDB } = require('../db/database');
const notify = require('../lib/notify');

const visible = rows => rows.filter(notify.allowed);

router.get('/', (req, res) => {
  const db = getDB();
  const rows = db.prepare('SELECT id, rule, area, title, body, url, created_at, read_at FROM notifications ORDER BY id DESC LIMIT 200').all();
  res.json({ items: visible(rows), unread: notify.unread(db) });
});
router.get('/unread', (req, res) => res.json({ unread: notify.unread(getDB()) }));

router.post('/read', (req, res) => {
  const db = getDB();
  const now = new Date().toISOString();
  const { ids, all } = req.body || {};
  if (all) db.prepare('UPDATE notifications SET read_at = ? WHERE read_at IS NULL').run(now);
  else for (const id of Array.isArray(ids) ? ids.slice(0, 200) : []) db.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND read_at IS NULL').run(now, Number(id) || 0);
  res.json({ unread: notify.unread(db) });
});

const settingsPayload = db => ({
  settings: notify.getSettings(db),
  groups: notify.AREAS.map(area => ({ area, rules: notify.RULES.filter(r => r.area === area && notify.allowed(r)).map(({ key, label, help }) => ({ key, label, help })) })).filter(g => g.rules.length),
});
router.get('/settings', (req, res) => res.json(settingsPayload(getDB())));
router.put('/settings', (req, res) => {
  const db = getDB();
  notify.saveSettings(db, { ...notify.getSettings(db), ...(req.body || {}) });
  res.json(settingsPayload(db));
});

module.exports = router;
