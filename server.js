const express = require('express');
const path = require('path');
const cors = require('cors');
const fs = require('fs');
const { execSync } = require('child_process');
const { initDB } = require('./db/database');
const { mountAuth, requireAuth, authEnabled } = require('./auth');

const app = express();
const PORT = process.env.PORT || 3001;
const SERVER_STARTED_AT = new Date().toISOString();

// Resolve SHA: build-info.json (written at build time) → env → git → 'dev'.
// build-info.json is the one that actually works on Railway: the runtime
// process does not see RAILWAY_GIT_COMMIT_SHA and the deploy image has no
// .git directory, which is why every build since v40 reported 'dev'.
function resolveBuild() {
  try {
    const info = JSON.parse(fs.readFileSync(path.join(__dirname, 'build-info.json'), 'utf8'));
    if (info.sha && info.sha !== 'dev') return { sha: info.sha, builtAt: info.builtAt, from: info.resolvedFrom || 'build-info' };
  } catch {}
  if (process.env.RAILWAY_GIT_COMMIT_SHA) return { sha: process.env.RAILWAY_GIT_COMMIT_SHA.slice(0, 7), from: 'env' };
  if (process.env.GIT_COMMIT_SHA) return { sha: process.env.GIT_COMMIT_SHA.slice(0, 7), from: 'env' };
  try { return { sha: execSync('git rev-parse --short HEAD').toString().trim(), from: 'git' }; } catch {}
  return { sha: 'dev', from: 'fallback' };
}
const BUILD_INFO = resolveBuild();
const BUILD_SHA = BUILD_INFO.sha;
const BUILD_TIME = BUILD_INFO.builtAt || process.env.BUILD_TIME || new Date().toISOString();

// Ensure data directory exists
const dataDir = path.dirname(process.env.DATABASE_PATH || './data/earned.db');
fs.mkdirSync(dataDir, { recursive: true });

// Initialize database
initDB();

// Templates reference exercises by name. A name with no matching row is
// dropped when a session is built, leaving a slot the app shows but cannot
// select — only discoverable mid-workout. Surface it at boot instead.
try {
  const { getDB } = require('./db/database');
  const { missingExercises } = require('./db/workoutTemplates');
  const missing = missingExercises(getDB());
  if (missing.length) {
    console.error(`[TEMPLATE] ${missing.length} exercise name(s) have no row in "exercises": ${missing.join(', ')}`);
    console.error('[TEMPLATE] Sessions using these slots will drop them silently.');
  }
} catch (err) {
  console.error(`[TEMPLATE] validation skipped: ${err.message}`);
}

app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Version endpoint — must never be cached
app.get('/api/version', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ sha: BUILD_SHA, builtAt: BUILD_TIME, startedAt: SERVER_STARTED_AT });
});

// MCP connector: OAuth discovery/authorize/token and the /mcp endpoint itself.
// Mounted above requireAuth on purpose — these carry a bearer token or the
// password form, not the app's session cookie, and authenticate themselves.
try {
  app.use(require('./routes/oauth'));
  app.use(require('./routes/mcp'));
} catch (err) {
  console.error(`[ROUTE FAILED] MCP connector: ${err.message}`);
}

// Login. With APP_PASSWORD set, every /api route below needs a session cookie.
mountAuth(app);
app.use(requireAuth);
if (!authEnabled()) console.warn('[AUTH] APP_PASSWORD is not set: the API is open and Money is disabled.');

// API routes — safe loader so a broken module degrades instead of crash-looping
function useRoute(path, mod) {
  try {
    app.use(path, require(mod));
  } catch (err) {
    console.error(`[ROUTE FAILED] ${path} (${mod}): ${err.message}`);
    app.use(path, (req, res) => res.status(503).json({ error: `${path} is temporarily unavailable` }));
  }
}

useRoute('/api/ingest', './routes/healthIngest');
useRoute('/api/foods', './routes/foods');
useRoute('/api/saved-meals', './routes/savedMeals');
useRoute('/api/food-logs', './routes/foodLogs');
useRoute('/api/exercise-logs', './routes/exerciseLogs');
useRoute('/api/sleep-logs', './routes/sleepLogs');
useRoute('/api/weight-logs', './routes/weightLogs');
useRoute('/api/points', './routes/points');
useRoute('/api/goal', './routes/goal');
useRoute('/api/weekly-summary', './routes/weeklySummary');
useRoute('/api/trends', './routes/trends');
useRoute('/api/suggestions', './routes/suggestions');
useRoute('/api/measurements', './routes/measurementLogs');
useRoute('/api/planning', './routes/planning');
useRoute('/api/dashboard', './routes/dashboard');
useRoute('/api/training', './routes/training');
useRoute('/api/rest-days', './routes/restDays');
useRoute('/api/push', './routes/push');
useRoute('/api/notifications', './routes/notifications');
useRoute('/api/bank', './routes/bank');
useRoute('/api/export', './routes/export');
useRoute('/api/recipes', './routes/recipes');
useRoute('/api/steps', './routes/steps');
useRoute('/api/money', './routes/money');
useRoute('/api/year', './routes/year');

// Serve React app in production
if (process.env.NODE_ENV === 'production') {
  const clientDist = path.join(__dirname, 'client', 'dist');

  // Service worker must not be cached — serve with no-cache headers
  app.get('/sw.js', (req, res) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.set('Service-Worker-Allowed', '/');
    res.sendFile(path.join(clientDist, 'sw.js'));
  });

  app.use(express.static(clientDist));
  app.get('*', (req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`Earned server up — sha=${BUILD_SHA} (from ${BUILD_INFO.from}) builtAt=${BUILD_TIME} port=${PORT}`);
});
