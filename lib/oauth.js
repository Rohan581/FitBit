// Minimal OAuth 2.1 authorization server, for one purpose only: letting Claude
// connect to this app's MCP endpoint as a custom connector.
//
// Why this exists at all, since a single-user app wants a single API key:
// Claude's `static_headers` auth — where you paste a bearer token when adding
// the connector — is in beta and limited to certain organizations. The two
// self-serve options are OAuth with Dynamic Client Registration, or no auth.
// No auth would publish this user's weight, body composition and food log to
// anyone who guessed the URL. So: OAuth.
//
// Everything here is pure except the storage calls, which take a db handle.
// No new dependencies — crypto and SQLite are enough.
//
// Deliberately NOT a general-purpose authorization server. There is one
// resource owner, identified by the app password. There are no scopes beyond
// read, no consent screen beyond the login, and no user table.

const crypto = require('crypto');

const ACCESS_TTL_S = 60 * 60;             // 1 hour
const REFRESH_TTL_S = 90 * 24 * 60 * 60;  // 90 days
const CODE_TTL_S = 60;                    // authorization codes are short-lived by spec

const b64url = (buf) => buf.toString('base64url');
const randomId = (bytes = 32) => b64url(crypto.randomBytes(bytes));
const sha256 = (s) => crypto.createHash('sha256').update(s).digest();

/** Constant-time compare that tolerates different lengths. */
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/** Tokens are stored hashed. A database dump must not yield usable credentials. */
const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

/**
 * PKCE S256 verification (RFC 7636).
 * Claude always sends code_challenge_method=S256, so `plain` is not accepted —
 * supporting it would only ever weaken this.
 */
function verifyPkce(codeVerifier, codeChallenge) {
  if (!codeVerifier || !codeChallenge) return false;
  // RFC 7636 §4.1: 43–128 characters from the unreserved set.
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(codeVerifier)) return false;
  return safeEqual(b64url(sha256(codeVerifier)), codeChallenge);
}

// ─── Discovery metadata ───────────────────────────────────────────────────────

/**
 * RFC 9728 protected resource metadata.
 * `resource` must equal the MCP URL exactly as the user types it into Claude,
 * path included, or Claude rejects the document.
 */
function protectedResourceMetadata(baseUrl) {
  return {
    resource: `${baseUrl}/mcp`,
    authorization_servers: [baseUrl],
    scopes_supported: ['read'],
    bearer_methods_supported: ['header'],
  };
}

/** RFC 8414 authorization server metadata. */
function authorizationServerMetadata(baseUrl) {
  return {
    issuer: baseUrl,
    authorization_endpoint: `${baseUrl}/oauth/authorize`,
    token_endpoint: `${baseUrl}/oauth/token`,
    registration_endpoint: `${baseUrl}/oauth/register`,
    scopes_supported: ['read', 'offline_access'],
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    // Claude registers as a public client through DCR, so it authenticates at
    // the token endpoint with nothing but its client_id.
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
  };
}

// ─── Storage ──────────────────────────────────────────────────────────────────

function ensureTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS oauth_clients (
      client_id TEXT PRIMARY KEY,
      client_name TEXT,
      redirect_uris TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS oauth_codes (
      code_hash TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      redirect_uri TEXT NOT NULL,
      code_challenge TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'read',
      expires_at INTEGER NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS oauth_tokens (
      token_hash TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      client_id TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'read',
      expires_at INTEGER NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_oauth_tokens_expiry ON oauth_tokens(expires_at);
  `);
}

/** Housekeeping. Expired rows are useless and codes are single-use anyway. */
function purgeExpired(db) {
  const now = Date.now();
  db.prepare('DELETE FROM oauth_codes WHERE expires_at < ?').run(now);
  db.prepare('DELETE FROM oauth_tokens WHERE expires_at < ?').run(now);
}

/**
 * Dynamic Client Registration (RFC 7591).
 * Open by design — DCR is unauthenticated in the spec and Claude needs it to
 * register itself. Registering a client grants nothing: every token still
 * requires the app password at /authorize. The redirect_uri allowlist below is
 * what stops a registered client being used to phish a code elsewhere.
 */
function registerClient(db, { client_name, redirect_uris }) {
  if (!Array.isArray(redirect_uris) || redirect_uris.length === 0) {
    return { error: 'invalid_redirect_uri', error_description: 'redirect_uris is required' };
  }
  const bad = redirect_uris.find(u => !isAllowedRedirect(u));
  if (bad) {
    return { error: 'invalid_redirect_uri', error_description: `redirect_uri not permitted: ${bad}` };
  }
  const client_id = randomId(16);
  db.prepare('INSERT INTO oauth_clients (client_id, client_name, redirect_uris) VALUES (?, ?, ?)')
    .run(client_id, String(client_name || 'Unnamed client').slice(0, 120), JSON.stringify(redirect_uris));
  return {
    client_id,
    client_name: client_name || 'Unnamed client',
    redirect_uris,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  };
}

/**
 * Which redirect URIs may be registered.
 *
 * Claude's hosted surfaces use one fixed callback. Claude Code uses a loopback
 * redirect on an ephemeral port, so the port is ignored for localhost and
 * 127.0.0.1 per RFC 8252 §7.3. Nothing else is accepted — an open redirect
 * registry would turn this into a code-stealing service.
 */
function isAllowedRedirect(uri) {
  if (uri === 'https://claude.ai/api/mcp/auth_callback') return true;
  let u;
  try { u = new URL(uri); } catch { return false; }
  return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
}

/** Loopback redirects match without their port; everything else must be exact. */
function redirectMatches(registered, requested) {
  if (registered === requested) return true;
  let a, b;
  try { a = new URL(registered); b = new URL(requested); } catch { return false; }
  const loopback = (h) => h === 'localhost' || h === '127.0.0.1';
  if (!loopback(a.hostname) || !loopback(b.hostname)) return false;
  return a.protocol === b.protocol && a.hostname === b.hostname && a.pathname === b.pathname;
}

function getClient(db, clientId) {
  const row = db.prepare('SELECT * FROM oauth_clients WHERE client_id = ?').get(String(clientId || ''));
  if (!row) return null;
  return { ...row, redirect_uris: JSON.parse(row.redirect_uris) };
}

function issueCode(db, { client_id, redirect_uri, code_challenge, scope = 'read' }) {
  const code = randomId(32);
  db.prepare(`
    INSERT INTO oauth_codes (code_hash, client_id, redirect_uri, code_challenge, scope, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(hashToken(code), client_id, redirect_uri, code_challenge, scope, Date.now() + CODE_TTL_S * 1000);
  return code;
}

/**
 * Redeem an authorization code. Single use: the row is deleted whether or not
 * the exchange validates, so a leaked code cannot be replayed after a failed
 * attempt either.
 */
function redeemCode(db, { code, client_id, redirect_uri, code_verifier }) {
  const hash = hashToken(code || '');
  const row = db.prepare('SELECT * FROM oauth_codes WHERE code_hash = ?').get(hash);
  db.prepare('DELETE FROM oauth_codes WHERE code_hash = ?').run(hash);

  if (!row) return { error: 'invalid_grant', error_description: 'unknown or already-used code' };
  if (row.expires_at < Date.now()) return { error: 'invalid_grant', error_description: 'code expired' };
  if (row.client_id !== client_id) return { error: 'invalid_grant', error_description: 'code issued to another client' };
  if (row.redirect_uri !== redirect_uri) return { error: 'invalid_grant', error_description: 'redirect_uri mismatch' };
  if (!verifyPkce(code_verifier, row.code_challenge)) return { error: 'invalid_grant', error_description: 'PKCE verification failed' };
  return { scope: row.scope };
}

function issueTokens(db, { client_id, scope = 'read' }) {
  const access = randomId(32);
  const refresh = randomId(32);
  const now = Date.now();
  const ins = db.prepare('INSERT INTO oauth_tokens (token_hash, kind, client_id, scope, expires_at) VALUES (?, ?, ?, ?, ?)');
  ins.run(hashToken(access), 'access', client_id, scope, now + ACCESS_TTL_S * 1000);
  ins.run(hashToken(refresh), 'refresh', client_id, scope, now + REFRESH_TTL_S * 1000);
  return {
    access_token: access,
    refresh_token: refresh,
    token_type: 'Bearer',
    expires_in: ACCESS_TTL_S,
    scope,
  };
}

/**
 * Refresh grant. The old refresh token is destroyed and a new one issued —
 * rotation is required for public clients by the MCP authorization spec, and
 * it is what makes a stolen refresh token detectable rather than permanent.
 */
function refreshTokens(db, { refresh_token, client_id }) {
  const hash = hashToken(refresh_token || '');
  const row = db.prepare("SELECT * FROM oauth_tokens WHERE token_hash = ? AND kind = 'refresh'").get(hash);
  if (!row) return { error: 'invalid_grant', error_description: 'unknown refresh token' };

  db.prepare('DELETE FROM oauth_tokens WHERE token_hash = ?').run(hash);

  if (row.expires_at < Date.now()) return { error: 'invalid_grant', error_description: 'refresh token expired' };
  if (row.client_id !== client_id) return { error: 'invalid_grant', error_description: 'refresh token issued to another client' };
  return issueTokens(db, { client_id, scope: row.scope });
}

/** Resolve a bearer access token, or null. */
function verifyAccessToken(db, token) {
  if (!token) return null;
  const row = db.prepare("SELECT * FROM oauth_tokens WHERE token_hash = ? AND kind = 'access'").get(hashToken(token));
  if (!row || row.expires_at < Date.now()) return null;
  return { client_id: row.client_id, scope: row.scope };
}

/** Bearer token from an Authorization header, or null. */
function bearerFrom(req) {
  const h = req.headers?.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : null;
}

/**
 * The public origin of this deployment, used to build discovery documents.
 * PUBLIC_URL wins; otherwise it is derived from the proxy headers Railway sets.
 */
function baseUrlFrom(req) {
  const configured = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
  if (configured) return configured;
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return `${proto}://${host}`;
}

module.exports = {
  ACCESS_TTL_S, REFRESH_TTL_S, CODE_TTL_S,
  verifyPkce, safeEqual, hashToken, randomId,
  protectedResourceMetadata, authorizationServerMetadata,
  ensureTables, purgeExpired,
  registerClient, isAllowedRedirect, redirectMatches, getClient,
  issueCode, redeemCode, issueTokens, refreshTokens, verifyAccessToken,
  bearerFrom, baseUrlFrom,
};
