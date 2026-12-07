const express = require('express');
const path = require('path');
const Database = require('better-sqlite3');
const router = express.Router();
const oauth = require('../lib/oauth');
const { getDB } = require('../db/database');
const mcpTools = require('../lib/mcpTools');

// MCP endpoint, Streamable HTTP transport. Stateless: every request carries its
// own bearer token and we hold no session, so there is nothing to resume and no
// server-initiated stream to keep open.
//
// Implemented directly rather than via @modelcontextprotocol/sdk. A read-only
// server needs `initialize`, `tools/list` and `tools/call` and nothing else,
// and skipping the SDK keeps this deployable without another dependency to
// keep in step with the protocol.

const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26'];
const SERVER_INFO = { name: 'fitbit', title: 'FitBit', version: '1.0.0' };

// ─── Read-only database handle ────────────────────────────────────────────────

let roDb = null;
/**
 * A second connection opened read-only. This is the hard guarantee that the
 * connector cannot write: SQLite refuses the write at the engine, so a bug in
 * the SQL checking in lib/mcpTools.js cannot turn into a modified row.
 */
function readonlyDb() {
  if (roDb) return roDb;
  getDB(); // make sure the file and schema exist before opening read-only
  const file = process.env.DATABASE_PATH || path.join(__dirname, '..', 'data', 'earned.db');
  roDb = new Database(file, { readonly: true });
  return roDb;
}

// ─── Auth ─────────────────────────────────────────────────────────────────────

function unauthorized(req, res, description) {
  // RFC 9728: point the client at the resource metadata so it can find the
  // authorization server on its own. This is what makes "add connector" work
  // in Claude without pasting anything.
  const url = `${oauth.baseUrlFrom(req)}/.well-known/oauth-protected-resource`;
  res.set('WWW-Authenticate',
    `Bearer realm="fitbit", resource_metadata="${url}"` +
    (description ? `, error="invalid_token", error_description="${description}"` : ''));
  res.status(401).json({ error: 'unauthorized', error_description: description || 'bearer token required' });
}

function authenticate(req, res) {
  const db = getDB();
  oauth.ensureTables(db);
  const token = oauth.bearerFrom(req);
  if (!token) { unauthorized(req, res); return null; }
  const grant = oauth.verifyAccessToken(db, token);
  if (!grant) { unauthorized(req, res, 'token is expired or unknown'); return null; }
  return grant;
}

// ─── JSON-RPC ─────────────────────────────────────────────────────────────────

const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
const err = (id, code, message, data) => ({
  jsonrpc: '2.0', id, error: data === undefined ? { code, message } : { code, message, data },
});

function handleMessage(msg) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return err(msg?.id ?? null, -32600, 'Invalid Request');
  }
  const { id, method, params } = msg;
  // A notification has no id and must not be answered.
  const isNotification = id === undefined || id === null;

  switch (method) {
    case 'initialize': {
      const asked = params?.protocolVersion;
      return ok(id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions:
          "Rohan's fitness and money app, read-only. Fitness: food logs, weight and body " +
          'measurements, lifting sessions with every set, steps and Apple Health workouts, sleep, ' +
          'water, recipes. Money: bank and card transactions ingested from email, categorised, with ' +
          'monthly totals against a spending cap — all amounts are INR. In money_tx only type=spend ' +
          'is real outgoing spending, and rows with type=duplicate are already discounted by the ' +
          "app's de-duper, so never count them. Call list_tables first if you need the data shape; " +
          'use query for anything the purpose-built tools do not cover. Nothing here can be modified.',
      });
    }

    case 'ping':
      return ok(id, {});

    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null;

    case 'tools/list':
      return ok(id, { tools: mcpTools.toolDefinitions() });

    case 'tools/call': {
      const name = params?.name;
      const out = mcpTools.callTool(readonlyDb(), name, params?.arguments);
      if (!out.ok) {
        // A tool-level failure is a successful call with isError set — the model
        // should see the message and correct itself, not get a protocol error.
        return ok(id, { content: [{ type: 'text', text: `Error: ${out.error}` }], isError: true });
      }
      return ok(id, {
        content: [{ type: 'text', text: JSON.stringify(out.result, null, 2) }],
        structuredContent: out.result && !Array.isArray(out.result) ? out.result : { result: out.result },
      });
    }

    case 'resources/list':
      return ok(id, { resources: [] });
    case 'prompts/list':
      return ok(id, { prompts: [] });

    default:
      return isNotification ? null : err(id, -32601, `Method not found: ${method}`);
  }
}

// ─── Transport ────────────────────────────────────────────────────────────────

router.post('/mcp', (req, res) => {
  if (!authenticate(req, res)) return;

  const body = req.body;
  const batch = Array.isArray(body) ? body : [body];
  if (!batch.length) return res.status(400).json(err(null, -32600, 'Invalid Request'));

  let replies;
  try {
    replies = batch.map(handleMessage).filter((r) => r !== null);
  } catch (e) {
    return res.status(500).json(err(body?.id ?? null, -32603, 'Internal error', e.message));
  }

  // All notifications: nothing to send back.
  if (!replies.length) return res.status(202).end();
  res.json(Array.isArray(body) ? replies : replies[0]);
});

// Streamable HTTP allows a server to decline the optional GET stream. We have no
// server-initiated messages, so 405 is the honest answer.
router.get('/mcp', (req, res) => {
  if (!authenticate(req, res)) return;
  res.set('Allow', 'POST').status(405).json({ error: 'this server does not offer an SSE stream' });
});

router.delete('/mcp', (req, res) => {
  if (!authenticate(req, res)) return;
  res.status(204).end(); // stateless, so there is no session to end
});

module.exports = router;
