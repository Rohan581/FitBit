const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const Database = require('node:sqlite').DatabaseSync;
const oauth = require('../lib/oauth');

// node:sqlite gives these tests a real database without better-sqlite3, which
// does not compile in CI. The API surface used here (prepare/run/get/exec) is
// the same, so the code under test is exercised unmodified.
function freshDb() {
  const db = new Database(':memory:');
  oauth.ensureTables(db);
  return db;
}

const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const b64url = (b) => b.toString('base64url');
const challengeFor = (verifier) => b64url(crypto.createHash('sha256').update(verifier).digest());
const VERIFIER = 'a'.repeat(64);
const CHALLENGE = challengeFor(VERIFIER);

function registered(db, redirect = CALLBACK) {
  const r = oauth.registerClient(db, { client_name: 'Claude', redirect_uris: [redirect] });
  assert.ok(r.client_id, `registration failed: ${JSON.stringify(r)}`);
  return r.client_id;
}

// ─── PKCE ─────────────────────────────────────────────────────────────────────

test('PKCE S256 accepts the matching verifier and nothing else', () => {
  assert.strictEqual(oauth.verifyPkce(VERIFIER, CHALLENGE), true);
  assert.strictEqual(oauth.verifyPkce('b'.repeat(64), CHALLENGE), false);
  assert.strictEqual(oauth.verifyPkce('', CHALLENGE), false);
  assert.strictEqual(oauth.verifyPkce(VERIFIER, ''), false);
});

test('PKCE rejects plain-method and malformed verifiers', () => {
  // A `plain` challenge is the verifier itself; supporting it would defeat PKCE.
  assert.strictEqual(oauth.verifyPkce(VERIFIER, VERIFIER), false);
  assert.strictEqual(oauth.verifyPkce('tooshort', challengeFor('tooshort')), false, 'under 43 chars');
  const long = 'a'.repeat(129);
  assert.strictEqual(oauth.verifyPkce(long, challengeFor(long)), false, 'over 128 chars');
  const illegal = 'a'.repeat(43) + '!';
  assert.strictEqual(oauth.verifyPkce(illegal, challengeFor(illegal)), false, 'illegal character');
});

// ─── Redirect URIs ────────────────────────────────────────────────────────────

test('only Claude callback and loopback redirects may be registered', () => {
  assert.ok(oauth.isAllowedRedirect(CALLBACK));
  assert.ok(oauth.isAllowedRedirect('http://localhost:3118/callback'));
  assert.ok(oauth.isAllowedRedirect('http://127.0.0.1:51234/callback'));
  // An open redirect registry would make this a code-stealing service.
  assert.ok(!oauth.isAllowedRedirect('https://evil.example.com/steal'));
  assert.ok(!oauth.isAllowedRedirect('https://claude.ai.evil.com/api/mcp/auth_callback'));
  assert.ok(!oauth.isAllowedRedirect('http://192.168.1.10/callback'));
  assert.ok(!oauth.isAllowedRedirect('not a url'));
});

test('registration refuses a disallowed redirect outright', () => {
  const db = freshDb();
  const r = oauth.registerClient(db, { client_name: 'Evil', redirect_uris: ['https://evil.example.com/cb'] });
  assert.strictEqual(r.error, 'invalid_redirect_uri');
  assert.strictEqual(db.prepare('SELECT COUNT(*) c FROM oauth_clients').get().c, 0);
});

test('loopback redirects match without the port, others must be exact', () => {
  assert.ok(oauth.redirectMatches('http://localhost:1111/callback', 'http://localhost:2222/callback'));
  assert.ok(oauth.redirectMatches('http://127.0.0.1:1/callback', 'http://127.0.0.1:65535/callback'));
  assert.ok(oauth.redirectMatches(CALLBACK, CALLBACK));
  assert.ok(!oauth.redirectMatches('http://localhost:1111/callback', 'http://localhost:1111/other'));
  assert.ok(!oauth.redirectMatches(CALLBACK, 'https://claude.ai/api/mcp/other'));
});

// ─── Full authorization code flow ─────────────────────────────────────────────

test('the happy path issues a working access token', () => {
  const db = freshDb();
  const client_id = registered(db);
  const code = oauth.issueCode(db, { client_id, redirect_uri: CALLBACK, code_challenge: CHALLENGE });

  const redeemed = oauth.redeemCode(db, { code, client_id, redirect_uri: CALLBACK, code_verifier: VERIFIER });
  assert.ok(!redeemed.error, JSON.stringify(redeemed));

  const tokens = oauth.issueTokens(db, { client_id, scope: redeemed.scope });
  assert.strictEqual(tokens.token_type, 'Bearer');
  assert.strictEqual(tokens.expires_in, oauth.ACCESS_TTL_S);
  assert.deepStrictEqual(oauth.verifyAccessToken(db, tokens.access_token), { client_id, scope: 'read' });
});

test('an authorization code is single use', () => {
  const db = freshDb();
  const client_id = registered(db);
  const code = oauth.issueCode(db, { client_id, redirect_uri: CALLBACK, code_challenge: CHALLENGE });
  const args = { code, client_id, redirect_uri: CALLBACK, code_verifier: VERIFIER };

  assert.ok(!oauth.redeemCode(db, args).error);
  assert.strictEqual(oauth.redeemCode(db, args).error, 'invalid_grant', 'replay must fail');
});

test('a failed exchange also burns the code', () => {
  // Otherwise an attacker with a stolen code could keep guessing the verifier.
  const db = freshDb();
  const client_id = registered(db);
  const code = oauth.issueCode(db, { client_id, redirect_uri: CALLBACK, code_challenge: CHALLENGE });

  assert.strictEqual(
    oauth.redeemCode(db, { code, client_id, redirect_uri: CALLBACK, code_verifier: 'b'.repeat(64) }).error,
    'invalid_grant'
  );
  assert.strictEqual(
    oauth.redeemCode(db, { code, client_id, redirect_uri: CALLBACK, code_verifier: VERIFIER }).error,
    'invalid_grant',
    'the correct verifier must not work after a failed attempt'
  );
});

test('a code cannot be redeemed by a different client or redirect', () => {
  const db = freshDb();
  const client_id = registered(db);
  const other = registered(db);
  const mk = () => oauth.issueCode(db, { client_id, redirect_uri: CALLBACK, code_challenge: CHALLENGE });

  assert.strictEqual(
    oauth.redeemCode(db, { code: mk(), client_id: other, redirect_uri: CALLBACK, code_verifier: VERIFIER }).error,
    'invalid_grant'
  );
  assert.strictEqual(
    oauth.redeemCode(db, { code: mk(), client_id, redirect_uri: 'http://localhost:9/cb', code_verifier: VERIFIER }).error,
    'invalid_grant'
  );
});

test('an expired code is refused', () => {
  const db = freshDb();
  const client_id = registered(db);
  const code = oauth.issueCode(db, { client_id, redirect_uri: CALLBACK, code_challenge: CHALLENGE });
  db.prepare('UPDATE oauth_codes SET expires_at = ?').run(Date.now() - 1000);
  const r = oauth.redeemCode(db, { code, client_id, redirect_uri: CALLBACK, code_verifier: VERIFIER });
  assert.strictEqual(r.error, 'invalid_grant');
  assert.match(r.error_description, /expired/);
});

// ─── Tokens ───────────────────────────────────────────────────────────────────

test('tokens are stored hashed, never in the clear', () => {
  const db = freshDb();
  const client_id = registered(db);
  const { access_token, refresh_token } = oauth.issueTokens(db, { client_id });
  const stored = db.prepare('SELECT token_hash FROM oauth_tokens').all().map(r => r.token_hash);
  assert.ok(!stored.includes(access_token), 'a database dump must not yield a usable token');
  assert.ok(!stored.includes(refresh_token));
  assert.ok(stored.includes(oauth.hashToken(access_token)));
});

test('refresh rotates: the old token dies, a new pair is issued', () => {
  const db = freshDb();
  const client_id = registered(db);
  const first = oauth.issueTokens(db, { client_id });

  const second = oauth.refreshTokens(db, { refresh_token: first.refresh_token, client_id });
  assert.ok(!second.error, JSON.stringify(second));
  assert.notStrictEqual(second.refresh_token, first.refresh_token);
  assert.ok(oauth.verifyAccessToken(db, second.access_token));

  // Reusing the old refresh token must fail — that is what makes theft detectable.
  assert.strictEqual(
    oauth.refreshTokens(db, { refresh_token: first.refresh_token, client_id }).error,
    'invalid_grant'
  );
});

test('a refresh token belonging to another client is refused', () => {
  const db = freshDb();
  const a = registered(db);
  const b = registered(db);
  const tokens = oauth.issueTokens(db, { client_id: a });
  assert.strictEqual(oauth.refreshTokens(db, { refresh_token: tokens.refresh_token, client_id: b }).error, 'invalid_grant');
});

test('expired and unknown access tokens do not verify', () => {
  const db = freshDb();
  const client_id = registered(db);
  const { access_token } = oauth.issueTokens(db, { client_id });
  assert.ok(oauth.verifyAccessToken(db, access_token));

  db.prepare("UPDATE oauth_tokens SET expires_at = ? WHERE kind = 'access'").run(Date.now() - 1);
  assert.strictEqual(oauth.verifyAccessToken(db, access_token), null);
  assert.strictEqual(oauth.verifyAccessToken(db, 'made-up'), null);
  assert.strictEqual(oauth.verifyAccessToken(db, ''), null);
  assert.strictEqual(oauth.verifyAccessToken(db, null), null);
});

test('a refresh token cannot be used as an access token', () => {
  const db = freshDb();
  const client_id = registered(db);
  const { refresh_token } = oauth.issueTokens(db, { client_id });
  assert.strictEqual(oauth.verifyAccessToken(db, refresh_token), null);
});

test('purgeExpired clears stale rows and leaves live ones', () => {
  const db = freshDb();
  const client_id = registered(db);
  oauth.issueTokens(db, { client_id });
  oauth.issueCode(db, { client_id, redirect_uri: CALLBACK, code_challenge: CHALLENGE });
  db.prepare("UPDATE oauth_tokens SET expires_at = ? WHERE kind = 'refresh'").run(Date.now() - 1);
  db.prepare('UPDATE oauth_codes SET expires_at = ?').run(Date.now() - 1);

  oauth.purgeExpired(db);
  assert.strictEqual(db.prepare('SELECT COUNT(*) c FROM oauth_codes').get().c, 0);
  assert.strictEqual(db.prepare('SELECT COUNT(*) c FROM oauth_tokens').get().c, 1, 'the live access token stays');
});

// ─── Discovery metadata ───────────────────────────────────────────────────────

test('protected resource metadata points at the MCP URL exactly', () => {
  const m = oauth.protectedResourceMetadata('https://fit.example.com');
  // Claude rejects the document if `resource` is not the URL the user typed.
  assert.strictEqual(m.resource, 'https://fit.example.com/mcp');
  assert.deepStrictEqual(m.authorization_servers, ['https://fit.example.com']);
});

test('authorization server metadata advertises what Claude requires', () => {
  const m = oauth.authorizationServerMetadata('https://fit.example.com');
  assert.strictEqual(m.issuer, 'https://fit.example.com');
  assert.ok(m.registration_endpoint, 'DCR is how Claude registers itself');
  assert.deepStrictEqual(m.code_challenge_methods_supported, ['S256']);
  // Claude's DCR client is public and authenticates with nothing but client_id.
  assert.ok(m.token_endpoint_auth_methods_supported.includes('none'));
  assert.ok(m.scopes_supported.includes('offline_access'), 'needed for a refresh token');
});

test('baseUrlFrom prefers PUBLIC_URL and strips trailing slashes', () => {
  const prev = process.env.PUBLIC_URL;
  process.env.PUBLIC_URL = 'https://configured.example.com/';
  assert.strictEqual(oauth.baseUrlFrom({ headers: {} }), 'https://configured.example.com');
  delete process.env.PUBLIC_URL;
  assert.strictEqual(
    oauth.baseUrlFrom({ headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'app.up.railway.app' } }),
    'https://app.up.railway.app'
  );
  if (prev === undefined) delete process.env.PUBLIC_URL; else process.env.PUBLIC_URL = prev;
});

test('bearerFrom reads the header and ignores anything else', () => {
  assert.strictEqual(oauth.bearerFrom({ headers: { authorization: 'Bearer abc123' } }), 'abc123');
  assert.strictEqual(oauth.bearerFrom({ headers: { authorization: 'bearer abc123' } }), 'abc123');
  assert.strictEqual(oauth.bearerFrom({ headers: { authorization: 'Basic abc123' } }), null);
  assert.strictEqual(oauth.bearerFrom({ headers: {} }), null);
});
