const express = require('express');
const router = express.Router();
const { getDB } = require('../db/database');
const oauth = require('../lib/oauth');
const { safeEqual } = require('../auth');

// OAuth endpoints for the MCP connector. See lib/oauth.js for why this exists.
//
// The resource owner is whoever knows APP_PASSWORD — there is one user. So
// /authorize is a password prompt, not a consent screen: approving the
// connector and proving who you are are the same act.

// RFC 6749 §4.1.3 requires form-urlencoded at the token endpoint, and Claude
// sends both the code exchange and refreshes that way. The app mounts
// express.json() globally, which would otherwise 415 these.
const form = express.urlencoded({ extended: false });

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ─── Discovery ────────────────────────────────────────────────────────────────

function resourceMetadata(req, res) {
  res.json(oauth.protectedResourceMetadata(oauth.baseUrlFrom(req)));
}
// Claude probes the path-suffixed form first, then the bare one.
router.get('/.well-known/oauth-protected-resource/mcp', resourceMetadata);
router.get('/.well-known/oauth-protected-resource', resourceMetadata);

router.get('/.well-known/oauth-authorization-server', (req, res) => {
  res.json(oauth.authorizationServerMetadata(oauth.baseUrlFrom(req)));
});
// Some clients look for the OIDC document instead.
router.get('/.well-known/openid-configuration', (req, res) => {
  res.json(oauth.authorizationServerMetadata(oauth.baseUrlFrom(req)));
});

// ─── Dynamic Client Registration (RFC 7591) ───────────────────────────────────

router.post('/oauth/register', (req, res) => {
  const db = getDB();
  oauth.ensureTables(db);
  oauth.purgeExpired(db);
  const result = oauth.registerClient(db, {
    client_name: req.body?.client_name,
    redirect_uris: req.body?.redirect_uris,
  });
  if (result.error) return res.status(400).json(result);
  res.status(201).json(result);
});

// ─── Authorization ────────────────────────────────────────────────────────────

/** Validate the query half of an authorization request. */
function checkAuthorizeRequest(db, q) {
  const client = oauth.getClient(db, q.client_id);
  if (!client) return { fatal: 'Unknown client. Remove the connector in Claude and add it again.' };

  const redirect_uri = String(q.redirect_uri || '');
  const matched = client.redirect_uris.find(u => oauth.redirectMatches(u, redirect_uri));
  // A redirect_uri that does not match is the one error that must NOT be sent
  // to the redirect_uri — that is exactly how an open redirect leaks codes.
  if (!matched) return { fatal: 'redirect_uri does not match the one registered for this client.' };

  if (q.response_type !== 'code') return { redirectError: 'unsupported_response_type' };
  if (q.code_challenge_method !== 'S256') return { redirectError: 'invalid_request', desc: 'PKCE S256 is required' };
  if (!q.code_challenge) return { redirectError: 'invalid_request', desc: 'code_challenge is required' };
  return { client, redirect_uri };
}

function sendToRedirect(res, redirect_uri, params) {
  const u = new URL(redirect_uri);
  for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, v);
  res.redirect(302, u.toString());
}

function loginPage({ q, error }) {
  const hidden = ['client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'response_type', 'scope']
    .map(k => `<input type="hidden" name="${k}" value="${escapeHtml(q[k] ?? '')}">`).join('');
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Connect FitBit to Claude</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; min-height:100vh; display:grid; place-items:center; background:#000; color:#fff;
         font-family:system-ui,-apple-system,sans-serif; padding:24px; }
  .card { width:100%; max-width:380px; }
  h1 { font-size:20px; margin:0 0 6px; }
  p { color:#9a9a9a; font-size:14px; line-height:1.5; margin:0 0 20px; }
  label { display:block; font-size:13px; color:#9a9a9a; margin-bottom:6px; }
  input[type=password] { width:100%; box-sizing:border-box; padding:12px; border-radius:10px;
         border:1px solid #2a2a2a; background:#121212; color:#fff; font-size:16px; }
  button { width:100%; margin-top:16px; padding:12px; border:0; border-radius:10px;
         background:#4ade80; color:#000; font-size:15px; font-weight:600; }
  .err { color:#f87171; font-size:13px; margin-top:12px; }
  .scope { margin-top:20px; padding:12px; border:1px solid #2a2a2a; border-radius:10px; font-size:13px; color:#9a9a9a; }
</style></head><body><div class="card">
  <h1>Connect FitBit to Claude</h1>
  <p>Claude is asking to read your FitBit data. Enter your app password to allow it.</p>
  <form method="post" action="/oauth/authorize">${hidden}
    <label for="pw">App password</label>
    <input id="pw" name="password" type="password" autocomplete="current-password" autofocus required>
    <button type="submit">Allow read access</button>
    ${error ? `<div class="err">${escapeHtml(error)}</div>` : ''}
  </form>
  <div class="scope">Grants <strong>read-only</strong> access: food logs, weight, training, goals and recipes. Claude cannot change or delete anything.</div>
</div></body></html>`;
}

router.get('/oauth/authorize', (req, res) => {
  const db = getDB();
  oauth.ensureTables(db);
  const check = checkAuthorizeRequest(db, req.query);
  if (check.fatal) return res.status(400).type('html').send(`<p>${escapeHtml(check.fatal)}</p>`);
  if (check.redirectError) {
    return sendToRedirect(res, String(req.query.redirect_uri), {
      error: check.redirectError, error_description: check.desc, state: req.query.state,
    });
  }
  res.type('html').send(loginPage({ q: req.query, error: null }));
});

router.post('/oauth/authorize', form, (req, res) => {
  const db = getDB();
  oauth.ensureTables(db);
  const check = checkAuthorizeRequest(db, req.body);
  if (check.fatal) return res.status(400).type('html').send(`<p>${escapeHtml(check.fatal)}</p>`);
  if (check.redirectError) {
    return sendToRedirect(res, String(req.body.redirect_uri), {
      error: check.redirectError, error_description: check.desc, state: req.body.state,
    });
  }

  const expected = process.env.APP_PASSWORD || '';
  if (!expected) {
    return res.status(503).type('html').send('<p>APP_PASSWORD is not set on the server, so the connector cannot be authorized.</p>');
  }
  if (!safeEqual(req.body.password || '', expected)) {
    return res.status(401).type('html').send(loginPage({ q: req.body, error: 'Wrong password.' }));
  }

  oauth.purgeExpired(db);
  const code = oauth.issueCode(db, {
    client_id: req.body.client_id,
    redirect_uri: check.redirect_uri,
    code_challenge: req.body.code_challenge,
    scope: 'read',
  });
  sendToRedirect(res, String(req.body.redirect_uri), { code, state: req.body.state });
});

// ─── Token ────────────────────────────────────────────────────────────────────

router.post('/oauth/token', form, (req, res) => {
  const db = getDB();
  oauth.ensureTables(db);
  res.set('Cache-Control', 'no-store');

  const { grant_type, client_id } = req.body || {};
  if (!oauth.getClient(db, client_id)) {
    return res.status(401).json({ error: 'invalid_client' });
  }

  if (grant_type === 'authorization_code') {
    const redeemed = oauth.redeemCode(db, {
      code: req.body.code,
      client_id,
      redirect_uri: req.body.redirect_uri,
      code_verifier: req.body.code_verifier,
    });
    if (redeemed.error) return res.status(400).json(redeemed);
    return res.json(oauth.issueTokens(db, { client_id, scope: redeemed.scope }));
  }

  if (grant_type === 'refresh_token') {
    const refreshed = oauth.refreshTokens(db, { refresh_token: req.body.refresh_token, client_id });
    if (refreshed.error) return res.status(400).json(refreshed);
    return res.json(refreshed);
  }

  res.status(400).json({ error: 'unsupported_grant_type' });
});

module.exports = router;
