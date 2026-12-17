const express = require('express');
const router = express.Router();
const { getDB } = require('../db/database');
const { todayIST } = require('../dateUtils');

router.get('/', (req, res) => {
  const db = getDB();
  const date = req.query.date || todayIST();
  const logs = db.prepare('SELECT * FROM exercise_logs WHERE date = ? ORDER BY logged_at').all(date);
  res.json(logs);
});

router.post('/', (req, res) => {
  const db = getDB();
  const { type, duration_min, intensity = 'moderate', notes = '' } = req.body;
  const date = req.body.date || todayIST();

  if (!type || !duration_min) {
    return res.status(400).json({ error: 'type and duration_min are required' });
  }

  const result = db.prepare(`
    INSERT INTO exercise_logs (date, type, duration_min, intensity, notes)
    VALUES (?, ?, ?, ?, ?)
  `).run(date, type, parseInt(duration_min), intensity, notes);

  res.status(201).json(db.prepare('SELECT * FROM exercise_logs WHERE id = ?').get(result.lastInsertRowid));
});

// PATCH /api/exercise-logs/:id — correct a logged session.
//
// The duration decides the points (30 at >=60 min, 25 at >=45, 20 at >=30,
// 12 below), and it is computed from the client's session timer. Anything that
// interrupts a session — a restart, a crash, re-entering a workout by hand
// afterwards — leaves a duration that understates the work and silently costs
// points, with no way to put it right. This is that way.
router.patch('/:id', (req, res) => {
  const db = getDB();
  const log = db.prepare('SELECT * FROM exercise_logs WHERE id = ?').get(req.params.id);
  if (!log) return res.status(404).json({ error: 'Log not found' });

  const { type, duration_min, intensity } = req.body;

  let duration = log.duration_min;
  if (duration_min !== undefined) {
    duration = parseInt(duration_min, 10);
    if (!Number.isFinite(duration) || duration < 1 || duration > 600) {
      return res.status(400).json({ error: 'duration_min must be between 1 and 600' });
    }
  }

  db.prepare('UPDATE exercise_logs SET type = ?, duration_min = ?, intensity = ? WHERE id = ?')
    .run(type ?? log.type, duration, intensity ?? log.intensity, req.params.id);

  res.json(db.prepare('SELECT * FROM exercise_logs WHERE id = ?').get(req.params.id));
});

router.delete('/:id', (req, res) => {
  const db = getDB();
  const log = db.prepare('SELECT id FROM exercise_logs WHERE id = ?').get(req.params.id);
  if (!log) return res.status(404).json({ error: 'Log not found' });
  db.prepare('DELETE FROM exercise_logs WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

module.exports = router;
