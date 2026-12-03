/**
 * "Conectar com renovação automática" (LiveBot).
 *
 * Fluxo OAuth "authorization code" da Twitch, feito uma vez:
 *   1. authUrl()  → link com response_type=code e um `state` aleatório (vale 15 min)
 *   2. a pessoa autoriza logada na conta do bot → vai pra https://localhost/?code=…&state=…
 *   3. connect()  → troca o code por access + refresh token (com o Client Secret),
 *                   confere conta/escopos e grava TWITCH_OAUTH + TWITCH_REFRESH_TOKEN no .env.
 * Depois disso o LiveBot (src/twitch-auth.js) renova sozinho.
 * Tokens nunca voltam pro navegador.
 */

const crypto = require('node:crypto');
const path = require('node:path');
const { ROOT, parseEnv } = require('./bots');
const { setEnvValues } = require('./settings');

const ENV = path.join(ROOT, 'LiveBot', '.env');
const REDIRECT = 'https://localhost';
// moderação automática do Knight precisa de banir/dar timeout e apagar mensagens
const SCOPES = [
  'chat:read',
  'chat:edit',
  'moderator:read:followers',
  'moderator:manage:banned_users',
  'moderator:manage:chat_messages'
];
const STATE_TTL = 15 * 60 * 1000;
const states = new Map(); // state → criado em

function authUrl() {
  const env = parseEnv(ENV) || {};
  const clientId = (env.TWITCH_CLIENT_ID || '').trim();
  if (!clientId) throw new Error('Defina o Client ID do app primeiro (Ajustes → Twitch).');
  const state = crypto.randomBytes(16).toString('hex');
  const now = Date.now();
  for (const [s, t] of states) if (now - t > STATE_TTL) states.delete(s);
  states.set(state, now);
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT,
    scope: SCOPES.join(' '),
    force_verify: 'true',
    state
  });
  return { url: `https://id.twitch.tv/oauth2/authorize?${q}`, bot: env.TWITCH_USERNAME || null };
}

/** aceita o endereço inteiro (https://localhost/?code=…) ou só o code */
function parseInput(input) {
  const s = String(input || '').trim();
  if (!s) throw new Error('Cole o endereço da página que deu erro (começa com https://localhost).');
  if (/^[a-z0-9]{20,40}$/i.test(s)) return { code: s, state: null };
  let u;
  try {
    u = new URL(s);
  } catch {
    throw new Error('Isso não parece o endereço certo — copie a barra de endereço inteira.');
  }
  const err = u.searchParams.get('error');
  if (err) throw new Error(`A Twitch recusou: ${u.searchParams.get('error_description') || err}`);
  if (u.hash.includes('access_token')) {
    throw new Error('Esse é o link antigo (token sem renovação). Use o botão "abrir autorização" daqui.');
  }
  const code = u.searchParams.get('code');
  if (!code) throw new Error('Não achei o "code" nesse endereço.');
  return { code, state: u.searchParams.get('state') };
}

async function connect({ input, clientSecret }) {
  const { code, state } = parseInput(input);
  if (state) {
    const t = states.get(state);
    if (!t || Date.now() - t > STATE_TTL) {
      throw new Error('Esse link de autorização expirou ou não foi gerado aqui. Abra a autorização de novo.');
    }
    states.delete(state);
  }

  const env = parseEnv(ENV) || {};
  const clientId = (env.TWITCH_CLIENT_ID || '').trim();
  const secret = String(clientSecret || '').trim() || (env.TWITCH_CLIENT_SECRET || '').trim();
  if (!clientId) throw new Error('Falta o Client ID (Ajustes → Twitch).');
  if (!secret) throw new Error('Falta o Client Secret do app.');
  if (!/^[a-z0-9]{20,64}$/i.test(secret)) throw new Error('Esse Client Secret não parece válido.');

  const res = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: secret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: REDIRECT
    })
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token || !j.refresh_token) {
    const m = String(j.message || '');
    if (/client secret/i.test(m)) throw new Error('A Twitch recusou o Client Secret — gere um novo no app e cole aqui.');
    if (/authorization code/i.test(m)) throw new Error('Esse code já foi usado ou venceu. Abra a autorização de novo.');
    if (/redirect/i.test(m)) throw new Error('O app precisa ter https://localhost nas URLs de redirecionamento.');
    throw new Error(`A Twitch recusou (${m || res.status}).`);
  }

  const v = await fetch('https://id.twitch.tv/oauth2/validate', {
    headers: { Authorization: `OAuth ${j.access_token}` }
  }).then((r) => r.json());
  const want = String(env.TWITCH_USERNAME || '').toLowerCase().replace(/^[@#]/, '');
  if (want && v.login !== want) {
    throw new Error(`Você autorizou logado como "${v.login}", mas o bot é "${want}". Abra numa aba anônima, logado no bot.`);
  }
  const missing = SCOPES.filter((s) => !(v.scopes || []).includes(s));
  if (missing.length) throw new Error(`Faltaram permissões: ${missing.join(', ')}.`);

  const updates = { TWITCH_OAUTH: `oauth:${j.access_token}`, TWITCH_REFRESH_TOKEN: j.refresh_token };
  if (clientSecret) updates.TWITCH_CLIENT_SECRET = secret;
  setEnvValues(ENV, updates);
  return { ok: true, login: v.login };
}

module.exports = { authUrl, connect };
