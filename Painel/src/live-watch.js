/**
 * Detector de live da Twitch (roda no painel, que fica sempre ligado).
 *
 * A cada minuto pergunta à Twitch (Helix /streams) se o canal do Knight está ao vivo,
 * usando o TWITCH_CLIENT_ID + TWITCH_OAUTH do LiveBot/.env. Quando aparece uma live NOVA
 * (id diferente da última), chama onLiveStart(stream) uma vez só.
 * O estado fica em Painel/data/live.json (reiniciar o painel no meio da live não repete o aviso).
 */

const fs = require('node:fs');
const path = require('node:path');

const ENV = process.env.PAINEL_LIVE_ENV || path.join(__dirname, '..', '..', 'LiveBot', '.env');
const FILE = process.env.PAINEL_LIVE_FILE || path.join(__dirname, '..', 'data', 'live.json');
const EVERY_MS = 60_000;

function readEnv() {
  const out = {};
  try {
    for (const line of fs.readFileSync(ENV, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/);
      if (!m) continue;
      let v = m[2].trim();
      if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
      out[m[1]] = v;
    }
  } catch {
    /* sem .env */
  }
  return out;
}

function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return { live: false, streamId: null };
  }
}
function save(st) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(st, null, 2));
  fs.renameSync(tmp, FILE);
}

let st = load();

/** Uma checagem. Exportada pra testes. */
async function check({ onLiveStart, fetchImpl = fetch } = {}) {
  const env = readEnv();
  const channel = String(env.TWITCH_CHANNEL || '').replace(/^#/, '').toLowerCase();
  const clientId = String(env.TWITCH_CLIENT_ID || '').trim();
  const token = String(env.TWITCH_OAUTH || '').replace(/^oauth:/i, '').trim();
  st.channel = channel || null;
  st.checkedAt = Date.now();
  if (!channel || !clientId || !token) {
    st.error = 'falta TWITCH_CHANNEL / TWITCH_CLIENT_ID / token no .env do Knight';
    save(st);
    return st;
  }
  let j;
  try {
    const res = await fetchImpl(`https://api.twitch.tv/helix/streams?user_login=${encodeURIComponent(channel)}`, {
      headers: { 'Client-ID': clientId, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000)
    });
    if (res.status === 401) throw new Error('token do Knight inválido/vencido');
    if (!res.ok) throw new Error(`Twitch respondeu ${res.status}`);
    j = await res.json();
  } catch (err) {
    st.error = err.name === 'TimeoutError' ? 'Twitch não respondeu' : err.message;
    save(st);
    return st;
  }
  st.error = null;
  const s = j.data?.[0];
  if (!s || s.type !== 'live') {
    st.live = false;
    save(st);
    return st;
  }
  const isNew = s.id !== st.streamId;
  Object.assign(st, {
    live: true,
    streamId: s.id,
    startedAt: Date.parse(s.started_at) || Date.now(),
    title: s.title,
    game: s.game_name,
    name: s.user_name
  });
  save(st);
  if (isNew) {
    const stream = { id: s.id, login: s.user_login, name: s.user_name, title: s.title, game: s.game_name, thumbnail: s.thumbnail_url };
    try {
      st.lastStart = { at: Date.now(), results: await onLiveStart?.(stream) };
    } catch (err) {
      st.lastStart = { at: Date.now(), error: err.message };
    }
    save(st);
  }
  return st;
}

function status() {
  return { ...st };
}

function start(opts) {
  const run = () => check(opts).catch(() => {});
  setTimeout(run, 5_000).unref();
  setInterval(run, EVERY_MS).unref();
}

/** só pros testes */
function _set(s) {
  st = s;
}

module.exports = { start, check, status, _set, FILE };
