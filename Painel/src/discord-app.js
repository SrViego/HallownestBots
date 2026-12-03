/**
 * Dados do app da Morgana no Discord (público? em quantos servidores?) + link de convite.
 *
 * GET https://discord.com/api/v10/applications/@me com o token do bot (só vai pro Discord).
 * Cache de 1h; refaz na hora se o token mudar.
 */

const crypto = require('node:crypto');

const RECHECK_MS = 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;

// o que a Morgana usa: ver/enviar/embeds/anexos/histórico/reações/emojis externos,
// gerenciar mensagens/cargos (autorole)/canais (tickets), kick/ban/castigo, audit log, voz
const PERMISSIONS = '1374661504214';
const PRIVILEGED = [
  { flag: 1 << 15, alt: 1 << 14, name: 'Server Members (membros)' },
  { flag: 1 << 19, alt: 1 << 18, name: 'Message Content (conteúdo das mensagens)' }
];

let cache = null;
let inflight = null;

async function fetchApp(token) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch('https://discord.com/api/v10/applications/@me', {
      headers: { Authorization: `Bot ${token}`, 'User-Agent': 'DiscordBot (painel-hallownest, 1.0)' },
      signal: ctrl.signal
    });
    if (res.status === 401) return { state: 'invalid' };
    if (!res.ok) return { state: 'error', error: `Discord respondeu ${res.status}` };
    const j = await res.json();
    const flags = Number(j.flags) || 0;
    return {
      state: 'ok',
      id: j.id,
      name: j.name,
      botPublic: !!j.bot_public,
      requireCodeGrant: !!j.bot_require_code_grant,
      guilds: j.approximate_guild_count ?? null,
      // intents privilegiados ligados no portal (flag "limited" vale até 100 servidores)
      intents: PRIVILEGED.map((p) => ({ name: p.name, on: !!(flags & p.flag) || !!(flags & p.alt) }))
    };
  } catch (err) {
    return { state: 'error', error: err.name === 'AbortError' ? 'sem resposta do Discord' : err.message };
  } finally {
    clearTimeout(timer);
  }
}

function appStatus(env) {
  const token = String(env.DISCORD_TOKEN || '').trim();
  if (!token) return { state: 'missing' };
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const fresh = cache && cache.hash === hash;
  const age = fresh ? Date.now() - cache.at : Infinity;
  const wait = fresh && cache.status.state === 'error' ? RETRY_MS : RECHECK_MS;
  if (age > wait && !inflight) {
    inflight = fetchApp(token)
      .then((status) => {
        cache = { hash, status, at: Date.now() };
      })
      .finally(() => {
        inflight = null;
      });
  }
  if (!fresh) return { state: 'checking' };
  const s = cache.status;
  if (s.state !== 'ok') return s;
  return {
    ...s,
    inviteUrl:
      'https://discord.com/oauth2/authorize' +
      `?client_id=${encodeURIComponent(s.id)}` +
      `&permissions=${PERMISSIONS}` +
      '&scope=bot+applications.commands',
    portalUrl: `https://discord.com/developers/applications/${encodeURIComponent(s.id)}/bot`
  };
}

/** Força nova consulta (ex.: a bot acabou de ligar — os intents com certeza mudaram). */
function invalidate() {
  if (cache) cache.at = 0;
}

module.exports = { appStatus, invalidate };
