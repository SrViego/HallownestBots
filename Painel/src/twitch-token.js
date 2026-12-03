/**
 * Validade do token da Twitch do LiveBot.
 *
 * Pergunta ao endpoint oficial https://id.twitch.tv/oauth2/validate (o que a Twitch
 * pede que apps façam ~1×/hora). O token só vai pra Twitch; aqui fica só um hash
 * pra saber se mudou no .env.
 */

const crypto = require('node:crypto');

const RECHECK_MS = 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;

let cache = null; // { hash, status, at }
let inflight = null;

const hashOf = (t) => crypto.createHash('sha256').update(t).digest('hex');

async function validate(token) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch('https://id.twitch.tv/oauth2/validate', {
      headers: { Authorization: `OAuth ${token}` },
      signal: ctrl.signal
    });
    const j = await res.json().catch(() => ({}));
    if (res.status === 401) return { state: 'invalid' };
    if (!res.ok) return { state: 'error', error: `Twitch respondeu ${res.status}` };
    return {
      state: 'ok',
      login: j.login,
      clientId: j.client_id,
      scopes: j.scopes || [],
      // expires_in = 0 → token sem validade
      expiresAt: j.expires_in ? Date.now() + j.expires_in * 1000 : null
    };
  } catch (err) {
    return { state: 'error', error: err.name === 'AbortError' ? 'sem resposta da Twitch' : err.message };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Devolve o último estado conhecido (síncrono) e, se estiver velho ou o token mudou,
 * dispara uma verificação em segundo plano.
 */
function tokenStatus(env) {
  const raw = String(env.TWITCH_OAUTH || '').replace(/^oauth:/i, '').trim();
  if (!raw) return { state: 'missing' };
  const hash = hashOf(raw);
  const fresh = cache && cache.hash === hash;
  const age = fresh ? Date.now() - cache.at : Infinity;
  const wait = fresh && cache.status.state === 'error' ? RETRY_MS : RECHECK_MS;
  if (age > wait && !inflight) {
    inflight = validate(raw)
      .then((status) => {
        cache = { hash, status, at: Date.now() };
      })
      .finally(() => {
        inflight = null;
      });
  }
  if (!fresh) return { state: 'checking' };

  const s = cache.status;
  const login = String(env.TWITCH_USERNAME || '').toLowerCase().replace(/^[@#]/, '');
  return {
    ...s,
    checkedAt: cache.at,
    loginMatch: s.login ? s.login === login : null,
    clientMatch: s.clientId ? s.clientId === String(env.TWITCH_CLIENT_ID || '').trim() : null,
    missingScopes: s.scopes
      ? ['chat:read', 'chat:edit', 'moderator:read:followers'].filter((x) => !s.scopes.includes(x))
      : [],
    // permissões que só a moderação automática usa (não quebram o chat se faltarem)
    missingModScopes: s.scopes
      ? ['moderator:manage:banned_users', 'moderator:manage:chat_messages'].filter((x) => !s.scopes.includes(x))
      : []
  };
}

module.exports = { tokenStatus };
