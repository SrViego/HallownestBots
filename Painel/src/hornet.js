/**
 * Ponte painel → API interna da Hornet (Morgana/src/systems/panel-api.js).
 *
 * A senha (PANEL_API_TOKEN) fica no .env da Hornet e NUNCA vai pro navegador:
 * o navegador fala com o painel, o painel fala com a bot.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { setEnvValues } = require('./settings');

const ENV = path.join(__dirname, '..', '..', 'Morgana', '.env');
const TIMEOUT_MS = 8000;

function readEnv() {
  const out = {};
  let raw = '';
  try {
    raw = fs.readFileSync(ENV, 'utf8');
  } catch {
    return out;
  }
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

/**
 * Garante uma senha no .env da Hornet. Devolve true se acabou de criar
 * (aí a bot precisa renascer pra ler).
 */
function ensureToken() {
  if (!fs.existsSync(ENV)) return false;
  const env = readEnv();
  if ((env.PANEL_API_TOKEN || '').length >= 32) return false;
  setEnvValues(ENV, { PANEL_API_TOKEN: crypto.randomBytes(32).toString('hex') });
  return true;
}

class HornetError extends Error {
  constructor(message, code, status = 502) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/**
 * @param {'GET'|'POST'} method
 * @param {string} route ex.: /guilds/123/settings
 */
async function call(method, route, body) {
  const env = readEnv();
  const token = env.PANEL_API_TOKEN || '';
  if (token.length < 32) throw new HornetError('O painel ainda não tem a senha da Hornet.', 'notoken', 503);
  const port = Number(env.PANEL_API_PORT || 7790);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(`http://127.0.0.1:${port}${route}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal
    });
  } catch (err) {
    if (err.name === 'AbortError') throw new HornetError('A Hornet não respondeu a tempo.', 'timeout', 504);
    throw new HornetError('A Hornet está dormindo (ou ligada sem a conexão com o painel).', 'offline', 503);
  } finally {
    clearTimeout(timer);
  }
  const j = await res.json().catch(() => ({}));
  if (res.status === 401) throw new HornetError('A senha mudou — Renasça a Hornet.', 'auth', 503);
  if (!res.ok) throw new HornetError(j.error || `erro ${res.status}`, 'api', res.status === 404 ? 404 : 400);
  return j;
}

module.exports = { ensureToken, call, HornetError };
