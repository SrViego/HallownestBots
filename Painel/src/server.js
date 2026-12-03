#!/usr/bin/env node
/**
 * 🕯️ Painel Hallownest — interface web unificada dos bots.
 *
 *   cd Painel && npm start        → http://127.0.0.1:7777
 *   PAINEL_PORT=8080 npm start
 *   npm run open                  → abre no navegador
 *
 * Sem dependências: http + child_process + Server-Sent Events.
 * Só escuta em 127.0.0.1 (nada exposto na rede).
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { BOTS } = require('./bots');
const settingsApi = require('./settings');
const twitchConnect = require('./twitch-connect');
const hornet = require('./hornet');
const discordApp = require('./discord-app');
const knightChat = require('../../LiveBot/src/chat-settings');
const knightCatalog = require('../../LiveBot/src/catalog');
const knightMod = require('../../LiveBot/src/moderation');
const { cleanKnightCustom } = require('./knight');
const liveWatch = require('./live-watch');
const KNIGHT_CMDS = path.join(__dirname, '..', '..', 'LiveBot', 'data', 'commands.json');

const PORT = Number(process.env.PAINEL_PORT || 7777);
const HOST = '127.0.0.1';
const PUBLIC = path.join(__dirname, '..', 'public');
const DATA = path.join(__dirname, '..', 'data');
const SETTINGS_FILE = path.join(DATA, 'painel.json');
const LOG_MAX = 1500;
const STOP_GRACE_MS = 8000;

/* ─────────────────────────── settings ─────────────────────────── */

function loadSettings() {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
  } catch {
    return { modes: {}, autostart: [] };
  }
}
function saveSettings() {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
}
const settings = loadSettings();
settings.modes ||= {};
settings.autostart ||= [];

/* ─────────────────────────── SSE ─────────────────────────── */

const clients = new Set();
function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
}

/* ─────────────────────────── overlay (OBS) ───────────────────────────
 * Só contadores + jogo atual, lidos de LiveBot/data/state.json.
 * Acompanha o ficheiro → funciona até com o LiveBot iniciado fora do painel.
 */

const LIVE_STATE = path.join(__dirname, '..', '..', 'LiveBot', 'data', 'state.json');
const overlayClients = new Set();
let overlayLast = '';

function readLiveState() {
  try {
    const s = JSON.parse(fs.readFileSync(LIVE_STATE, 'utf8'));
    const c = s.counters || {};
    return {
      counters: { morte: Number(c.morte) || 0, win: Number(c.win) || 0, hype: Number(c.hype) || 0 },
      game: s.brb ? 'Já volto' : s.currentGame || null,
      // próximos pedidos (overlay /pedidos)
      requests: (Array.isArray(s.requests) ? s.requests : []).slice(0, 10).map((r) => ({ text: String(r.text || '').slice(0, 120), user: String(r.user || '').slice(0, 40) }))
    };
  } catch {
    return { counters: { morte: 0, win: 0, hype: 0 }, game: null, requests: [] };
  }
}

function pushOverlay(st = readLiveState()) {
  const key = JSON.stringify(st);
  if (key === overlayLast) return;
  overlayLast = key;
  const msg = `event: state\ndata: ${key}\n\n`;
  for (const res of overlayClients) res.write(msg);
  broadcast('counters', { bot: 'livebot', counters: st.counters });
}

overlayLast = JSON.stringify(readLiveState());
fs.watchFile(LIVE_STATE, { interval: 400 }, () => pushOverlay());

/* ─────────────────────────── runners ─────────────────────────── */

const runners = new Map();
for (const bot of BOTS) {
  runners.set(bot.id, {
    bot,
    proc: null,
    follower: null,
    status: 'stopped',
    mode: settings.modes[bot.id] && bot.modes.includes(settings.modes[bot.id])
      ? settings.modes[bot.id]
      : bot.modes[0],
    startedAt: 0,
    exitCode: null,
    logs: [],
    seq: 0,
    partial: { stdout: '', stderr: '' },
    flushTimer: { stdout: null, stderr: null },
    statusLine: null,
    killTimer: null,
    wantStop: false
  });
}

function pushLog(r, text, stream = 'out') {
  const entry = { id: ++r.seq, t: Date.now(), stream, text };
  r.logs.push(entry);
  if (r.logs.length > LOG_MAX) r.logs.splice(0, r.logs.length - LOG_MAX);
  broadcast('log', { bot: r.bot.id, ...entry });
}

function sys(r, text) {
  pushLog(r, text, 'sys');
}

function handleLine(r, line, stream) {
  // eslint-disable-next-line no-control-regex
  const plain = line.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
  if (!plain.trim()) return;
  if (r.bot.statusLine && r.bot.statusLine.test(plain)) {
    r.statusLine = line.trim();
    broadcast('statusline', { bot: r.bot.id, line: r.statusLine });
    return;
  }
  pushLog(r, line.replace(/\s+$/, ''), stream === 'stderr' ? 'err' : 'out');
}

function feed(r, chunk, stream) {
  r.partial[stream] += chunk.toString('utf8');
  const parts = r.partial[stream].split(/\r\n|\n|\r/);
  r.partial[stream] = parts.pop();
  for (const p of parts) handleLine(r, p, stream);
  // prompts (ex.: "viego> ") ficam sem \n — despeja depois de um instante
  clearTimeout(r.flushTimer[stream]);
  if (r.partial[stream]) {
    r.flushTimer[stream] = setTimeout(() => {
      const rest = r.partial[stream];
      r.partial[stream] = '';
      // não mostra o prompt do readline do Quirrel (o painel tem o seu)
      // eslint-disable-next-line no-control-regex
      if (r.bot.interactive && /^\S*>\s*$/.test(rest.replace(/\x1b\[[0-9;]*m/g, ''))) return;
      handleLine(r, rest, stream);
    }, 200);
  }
}

function setStatus(r, status, extra = {}) {
  if (r.bot.id === 'morgana' && status === 'running' && r.status !== 'running') {
    discordApp.invalidate();
    setTimeout(() => pollHornet().catch(() => {}), 8000);
  }
  r.status = status;
  Object.assign(r, extra);
  broadcast('status', publicState(r));
}

function publicState(r) {
  return {
    id: r.bot.id,
    status: r.status,
    mode: r.mode,
    pid: r.proc?.pid || null,
    startedAt: r.startedAt,
    exitCode: r.exitCode,
    statusLine: r.statusLine
  };
}

/* ── modo local (processo filho) ── */

function startLocal(r) {
  const [cmd, args] = r.bot.cmd;
  if (!fs.existsSync(path.join(r.bot.dir, 'node_modules')) && r.bot.id !== 'quirrel') {
    sys(r, '⚠ node_modules em falta — corre "npm install" na pasta do bot.');
  }
  let proc;
  try {
    proc = spawn(cmd, args, {
      cwd: r.bot.dir,
      env: { ...process.env, FORCE_COLOR: '1', PAINEL: '1' },
      stdio: r.bot.ipc ? ['pipe', 'pipe', 'pipe', 'ipc'] : ['pipe', 'pipe', 'pipe'],
      serialization: 'json',
      detached: true // grupo próprio → matar tudo junto
    });
  } catch (err) {
    sys(r, `✗ não consegui iniciar: ${err.message}`);
    setStatus(r, 'crashed');
    return;
  }
  r.wantStop = false;
  r.statusLine = null;
  r.exitCode = null;
  r.proc = proc;
  setStatus(r, 'running', { startedAt: Date.now() });
  sys(r, `▶ iniciado (pid ${proc.pid}) — ${cmd} ${args.join(' ')}`);

  proc.stdout.on('data', (c) => feed(r, c, 'stdout'));
  proc.stderr.on('data', (c) => feed(r, c, 'stderr'));
  proc.stdin.on('error', () => {});
  if (r.bot.ipc) {
    proc.on('message', (m) => {
      if (!m || typeof m !== 'object') return;
      if (m.type === 'counters' && m.counters) {
        r.counters = m.counters;
        broadcast('counters', { bot: r.bot.id, counters: m.counters });
        // mais rápido que esperar o ficheiro
        pushOverlay({ ...readLiveState(), counters: { morte: 0, win: 0, hype: 0, ...m.counters } });
      } else if (m.type === 'modlog' && m.entry) {
        broadcast('modlog', { bot: r.bot.id, entry: m.entry });
      } else if (m.type === 'reply' && r.pending?.has(m.id)) {
        r.pending.get(m.id)(m);
        r.pending.delete(m.id);
      }
    });
  }
  proc.on('error', (err) => sys(r, `✗ ${err.message}`));
  proc.on('exit', (code, signal) => {
    clearTimeout(r.killTimer);
    for (const s of ['stdout', 'stderr']) {
      if (r.partial[s]) handleLine(r, r.partial[s], s);
      r.partial[s] = '';
    }
    const clean = r.wantStop || code === 0;
    sys(r, `■ terminou (${signal || `código ${code}`})`);
    r.proc = null;
    setStatus(r, clean ? 'stopped' : 'crashed', { exitCode: code });
  });
}

function killGroup(proc, sig) {
  try {
    process.kill(-proc.pid, sig);
  } catch {
    try {
      proc.kill(sig);
    } catch {
      /* já morreu */
    }
  }
}

function stopLocal(r) {
  if (!r.proc) return;
  r.wantStop = true;
  setStatus(r, 'stopping');
  const proc = r.proc;
  if (r.bot.quitLine && proc.stdin.writable) {
    proc.stdin.write(`${r.bot.quitLine}\n`);
    setTimeout(() => r.proc === proc && killGroup(proc, 'SIGTERM'), 1500);
  } else {
    killGroup(proc, 'SIGTERM');
  }
  r.killTimer = setTimeout(() => {
    if (r.proc === proc) {
      sys(r, '⚠ não saiu a tempo — SIGKILL');
      killGroup(proc, 'SIGKILL');
    }
  }, STOP_GRACE_MS);
}

/** pedido pro bot pelo canal IPC, com resposta (ou timeout) */
let ipcSeq = 0;
function ipcRequest(r, msg, ms = 4000) {
  return new Promise((resolve) => {
    if (!r.proc?.connected) return resolve({ ok: false, error: 'sem canal com o bot' });
    const id = ++ipcSeq;
    r.pending ||= new Map();
    const t = setTimeout(() => {
      r.pending.delete(id);
      resolve({ ok: false, error: 'o bot não respondeu' });
    }, ms);
    r.pending.set(id, (m) => {
      clearTimeout(t);
      resolve(m);
    });
    try {
      r.proc.send({ ...msg, id });
    } catch (err) {
      clearTimeout(t);
      r.pending.delete(id);
      resolve({ ok: false, error: err.message });
    }
  });
}

/* ── modo docker (Morgana: docker compose) ── */

function compose(r, args, { log = true } = {}) {
  return new Promise((resolve) => {
    const p = spawn('docker', ['compose', ...args], { cwd: r.bot.dir, env: process.env });
    let out = '';
    p.stdout.on('data', (c) => {
      out += c;
      if (log) feed(r, c, 'stdout');
    });
    p.stderr.on('data', (c) => {
      if (log) feed(r, c, 'stderr');
    });
    p.on('error', (err) => {
      if (log) sys(r, `✗ docker: ${err.message}`);
      resolve({ code: -1, out });
    });
    p.on('exit', (code) => resolve({ code, out }));
  });
}

function followDockerLogs(r) {
  if (r.follower) return;
  const f = spawn('docker', ['compose', 'logs', '-f', '--tail', '80', '--no-color'], {
    cwd: r.bot.dir,
    env: process.env
  });
  r.follower = f;
  f.stdout.on('data', (c) => feed(r, c, 'stdout'));
  f.stderr.on('data', (c) => feed(r, c, 'stderr'));
  f.on('error', () => {});
  f.on('exit', () => {
    if (r.follower === f) r.follower = null;
  });
}

function stopFollower(r) {
  if (r.follower) {
    r.follower.kill('SIGTERM');
    r.follower = null;
  }
}

async function dockerStatus(r) {
  const { code, out } = await compose(r, ['ps', '--all', '--format', 'json'], { log: false });
  if (code !== 0) return null;
  let rows = [];
  const s = out.trim();
  if (!s) return { running: false, services: [] };
  try {
    rows = s.startsWith('[') ? JSON.parse(s) : s.split('\n').map((l) => JSON.parse(l));
  } catch {
    return null;
  }
  const services = rows.map((x) => ({
    service: x.Service,
    state: x.State,
    health: x.Health || null,
    status: x.Status
  }));
  const bot = services.find((x) => x.service === 'bot');
  return { running: bot?.state === 'running', services };
}

let dockerPolling = false;
async function pollDocker() {
  if (dockerPolling) return;
  dockerPolling = true;
  try {
    for (const r of runners.values()) {
      if (r.mode !== 'docker' || ['starting', 'stopping'].includes(r.status)) continue;
      const st = await dockerStatus(r);
      if (!st) continue;
      r.docker = st.services;
      if (st.running && r.status !== 'running') {
        setStatus(r, 'running', { startedAt: r.startedAt || Date.now() });
        followDockerLogs(r);
      } else if (!st.running && r.status === 'running') {
        stopFollower(r);
        setStatus(r, 'stopped');
      } else {
        broadcast('docker', { bot: r.bot.id, services: st.services });
      }
    }
  } finally {
    dockerPolling = false;
  }
}
setInterval(pollDocker, 5000).unref();

async function startDocker(r) {
  setStatus(r, 'starting');
  sys(r, '▶ docker compose up -d --build …');
  const { code } = await compose(r, ['up', '-d', '--build']);
  if (code !== 0) {
    sys(r, `✗ docker compose falhou (código ${code})`);
    setStatus(r, 'crashed', { exitCode: code });
    return;
  }
  setStatus(r, 'running', { startedAt: Date.now(), exitCode: null });
  followDockerLogs(r);
}

async function stopDocker(r) {
  setStatus(r, 'stopping');
  stopFollower(r);
  sys(r, '■ docker compose down …');
  const { code } = await compose(r, ['down']);
  setStatus(r, code === 0 ? 'stopped' : 'crashed', { exitCode: code });
}

/* ── ações ── */

async function start(r) {
  if (['running', 'starting'].includes(r.status)) return;
  if (r.mode === 'docker') return startDocker(r);
  return startLocal(r);
}

async function stop(r) {
  if (r.mode === 'docker') {
    if (r.status === 'stopped') return;
    return stopDocker(r);
  }
  return stopLocal(r);
}

function waitStopped(r, ms = STOP_GRACE_MS + 2000) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const tick = () => {
      if (!r.proc && r.status !== 'stopping') return resolve();
      if (Date.now() - t0 > ms) return resolve();
      setTimeout(tick, 150);
    };
    tick();
  });
}

async function restart(r) {
  await stop(r);
  await waitStopped(r);
  await start(r);
}

/* ─────────────────────────── HTTP ─────────────────────────── */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req, limit = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('corpo grande demais'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

function parseEnvFile(file) {
  const out = {};
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*['"]?([^'"#\s]*)/);
      if (m) out[m[1]] = m[2];
    }
  } catch {
    /* sem .env */
  }
  return out;
}

/* estado ao vivo da Hornet (servidores reais, conectada?) — pro cartão Convite */
let hornetLive = null;
async function pollHornet() {
  const r = runners.get('morgana');
  if (r?.status !== 'running') {
    hornetLive = null;
    return;
  }
  try {
    hornetLive = await hornet.call('GET', '/status');
  } catch {
    hornetLive = null;
  }
}
setInterval(() => pollHornet().catch(() => {}), 20_000).unref();

function botSummary(r) {
  let info = null;
  try {
    info = r.bot.info();
  } catch (err) {
    info = { error: err.message };
  }
  if (r.bot.id === 'morgana' && info && !info.error) info.live = hornetLive;
  return {
    id: r.bot.id,
    name: r.bot.name,
    kind: r.bot.kind,
    blurb: r.bot.blurb,
    accent: r.bot.accent,
    modes: r.bot.modes,
    interactive: r.bot.interactive,
    hasSettings: !!r.bot.settings,
    autostart: settings.autostart.includes(r.bot.id),
    docker: r.docker || null,
    ...publicState(r),
    info
  };
}

const server = http.createServer(async (req, res) => {
  // anti DNS-rebinding: só aceita Host local
  if (!ALLOWED_HOSTS.has(req.headers.host || '')) return send(res, 403, { error: 'host' });

  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;

  if (req.method === 'POST') {
    // anti-CSRF: tem de vir da própria página e em JSON
    const origin = req.headers.origin;
    if (origin && !ALLOWED_HOSTS.has(origin.replace(/^https?:\/\//, ''))) {
      return send(res, 403, { error: 'origin' });
    }
    if (!(req.headers['content-type'] || '').startsWith('application/json')) {
      return send(res, 415, { error: 'json' });
    }
  }

  try {
    if (req.method === 'GET' && p === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive'
      });
      res.write('retry: 2000\n\n');
      clients.add(res);
      const ka = setInterval(() => res.write(': ka\n\n'), 25000);
      req.on('close', () => {
        clearInterval(ka);
        clients.delete(res);
      });
      return;
    }

    if (req.method === 'GET' && p === '/api/overlay/state') {
      return send(res, 200, readLiveState());
    }
    if (req.method === 'GET' && p === '/api/overlay/stream') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive'
      });
      res.write(`retry: 2000\n\nevent: state\ndata: ${JSON.stringify(readLiveState())}\n\n`);
      overlayClients.add(res);
      const ka = setInterval(() => res.write(': ka\n\n'), 25000);
      req.on('close', () => {
        clearInterval(ka);
        overlayClients.delete(res);
      });
      return;
    }

    /* ── Hornet: configurar servidores (proxy pra API interna da bot) ── */
    const hm = p.match(/^\/api\/hornet\/(status|guilds)(?:\/(\d{17,20})(?:\/(settings|test|reaction-roles|giveaways))?)?$/);
    if (hm) {
      const [, what, gid, act] = hm;
      try {
        if (what === 'status' && !gid && req.method === 'GET') return send(res, 200, await hornet.call('GET', '/status'));
        if (what === 'guilds' && !gid && req.method === 'GET') return send(res, 200, await hornet.call('GET', '/guilds'));
        if (what === 'guilds' && gid && !act && req.method === 'GET') return send(res, 200, await hornet.call('GET', `/guilds/${gid}`));
        if (what === 'guilds' && gid && act && req.method === 'POST') {
          const body = await readBody(req, 256 * 1024);
          const out = await hornet.call('POST', `/guilds/${gid}/${act}`, body);
          if (act === 'settings') sys(runners.get('morgana'), `✎ servidor ${gid}: ${out.changed?.length ?? 0} ajuste(s) aplicados na hora`);
          return send(res, 200, out);
        }
        return send(res, 405, { error: 'método' });
      } catch (err) {
        if (err instanceof hornet.HornetError) return send(res, err.status, { error: err.message, code: err.code });
        throw err;
      }
    }

    if (req.method === 'GET' && p === '/api/live') return send(res, 200, liveWatch.status());

    if (req.method === 'GET' && p === '/api/bots') {
      return send(res, 200, [...runners.values()].map(botSummary));
    }

    const m = p.match(/^\/api\/bots\/([a-z]+)(?:\/([a-z]+))?$/);
    if (m) {
      const r = runners.get(m[1]);
      if (!r) return send(res, 404, { error: 'bot desconhecido' });
      const action = m[2] || '';

      if (req.method === 'GET' && action === '') return send(res, 200, botSummary(r));
      if (req.method === 'GET' && action === 'settings') {
        const s = settingsApi.getSettings(r.bot.id);
        return s ? send(res, 200, s) : send(res, 404, { error: 'sem ajustes' });
      }
      if (req.method === 'GET' && action === 'chat' && r.bot.id === 'livebot') {
        let custom = {};
        try {
          custom = JSON.parse(fs.readFileSync(KNIGHT_CMDS, 'utf8'));
        } catch {
          /* sem comandos próprios */
        }
        const info = r.bot.info();
        return send(res, 200, {
          settings: knightChat.load(),
          defaults: knightChat.DEFAULTS,
          catalog: knightCatalog.CATALOG,
          custom,
          modlog: knightMod.readLog().slice(0, 100),
          token: { state: info?.token?.state, missingModScopes: info?.token?.missingModScopes || [] },
          bot: (parseEnvFile(path.join(r.bot.dir, '.env')).TWITCH_USERNAME || '').toLowerCase(),
          running: r.status === 'running'
        });
      }
      if (req.method === 'GET' && action === 'twitchauth' && r.bot.id === 'livebot') {
        return send(res, 200, twitchConnect.authUrl());
      }
      if (req.method === 'GET' && action === 'logs') {
        const since = Number(url.searchParams.get('since') || 0);
        return send(res, 200, r.logs.filter((l) => l.id > since));
      }

      if (req.method === 'POST') {
        const body = await readBody(req);
        switch (action) {
          case 'start':
            start(r);
            return send(res, 202, { ok: true });
          case 'stop':
            stop(r);
            return send(res, 202, { ok: true });
          case 'restart':
            restart(r);
            return send(res, 202, { ok: true });
          case 'clear':
            r.logs = [];
            broadcast('cleared', { bot: r.bot.id });
            return send(res, 200, { ok: true });
          case 'mode': {
            if (!r.bot.modes.includes(body.mode)) return send(res, 400, { error: 'modo inválido' });
            if (r.status !== 'stopped' && r.status !== 'crashed') {
              return send(res, 409, { error: 'para o bot antes de trocar de modo' });
            }
            r.mode = body.mode;
            settings.modes[r.bot.id] = body.mode;
            saveSettings();
            setStatus(r, r.status);
            if (r.mode === 'docker') pollDocker();
            return send(res, 200, { ok: true });
          }
          case 'autostart': {
            const on = !!body.on;
            settings.autostart = settings.autostart.filter((x) => x !== r.bot.id);
            if (on) settings.autostart.push(r.bot.id);
            saveSettings();
            return send(res, 200, { ok: true });
          }
          case 'settings': {
            const out = settingsApi.saveSettings(r.bot.id, body);
            if (out.envChanged) sys(r, '✎ .env atualizado pelo painel — Renascer para aplicar');
            if (out.scenesChanged) {
              sys(r, '✎ cenas do OBS atualizadas (valem já, sem reiniciar)');
              if (r.proc?.connected) ipcRequest(r, { type: 'obs-sync' });
            }
            return send(res, 200, { ...out, running: r.status === 'running' });
          }
          case 'chat': {
            if (r.bot.id !== 'livebot') return send(res, 400, { error: 'só o Knight' });
            const out = {};
            if (body.settings) out.settings = knightChat.save(body.settings);
            if (body.custom) {
              out.custom = cleanKnightCustom(body.custom);
              const tmp = `${KNIGHT_CMDS}.painel.tmp`;
              fs.writeFileSync(tmp, `${JSON.stringify(out.custom, null, 2)}\n`);
              fs.renameSync(tmp, KNIGHT_CMDS);
            }
            sys(r, '✎ chat do Knight atualizado pelo painel (vale na hora)');
            return send(res, 200, { ok: true, ...out });
          }
          case 'chattest': {
            // testa uma mensagem contra as regras que estão NA TELA (sem salvar)
            if (r.bot.id !== 'livebot') return send(res, 400, { error: 'só o Knight' });
            const M = knightChat.sanitize(body.settings || {}).moderation;
            const text = String(body.text || '').slice(0, 500);
            let hit = null;
            if (M.spamBots && knightMod.isSpamBot(text, { extra: M.extraSpam })) hit = { reason: 'bot de venda de viewers/seguidores', action: M.spamAction };
            else {
              const w = knightMod.badWord(text, M.words);
              if (w) hit = { reason: `palavra proibida (${w})`, action: M.wordsAction };
              else if (M.links) {
                const h = knightMod.badLink(text, M.allowedDomains);
                if (h) hit = { reason: `link não permitido (${h})`, action: M.linksAction };
              }
            }
            return send(res, 200, { hit, enabled: M.enabled });
          }
          case 'requests': {
            if (r.bot.id !== 'livebot') return send(res, 400, { error: 'só o Knight' });
            const op = body.op;
            const at = Number(body.at);
            if (!['clear', 'remove'].includes(op) || (op === 'remove' && !Number.isFinite(at))) {
              return send(res, 400, { error: 'pedido inválido' });
            }
            if (r.proc) {
              if (!r.proc.connected) return send(res, 409, { error: 'O Knight foi ligado antes desta função existir — clique em Renascer.' });
              const out = await ipcRequest(r, { type: 'requests', op, at });
              return send(res, out.ok ? 200 : 502, out.ok ? { ok: true, live: true } : { error: out.error });
            }
            if (r.status === 'starting' || r.status === 'stopping') return send(res, 409, { error: 'espere o bot terminar de ligar/desligar' });
            const left = settingsApi.editLiveRequests(op, at);
            sys(r, `✎ pedidos ${op === 'clear' ? 'zerados' : 'removido 1'} pelo painel (restam ${left})`);
            return send(res, 200, { ok: true, live: false, left });
          }
          case 'counter': {
            if (!r.bot.ipc) return send(res, 400, { error: 'este bot não tem contadores' });
            const { key, op } = body;
            if (!['morte', 'win', 'hype'].includes(key) || !['inc', 'dec', 'reset'].includes(op)) {
              return send(res, 400, { error: 'pedido inválido' });
            }
            if (r.proc) {
              if (!r.proc.connected) {
                return send(res, 409, { error: 'O LiveBot foi ligado antes desta função existir — clica em Renascer.' });
              }
              const out = await ipcRequest(r, { type: 'counter', key, op });
              return send(res, out.ok ? 200 : 502, out.ok ? { ok: true, live: true } : { error: out.error });
            }
            if (r.status === 'starting' || r.status === 'stopping') {
              return send(res, 409, { error: 'espera o bot terminar de ligar/desligar' });
            }
            // bot parado → mexe no ficheiro direto (seguro: ninguém o tem em memória)
            const counters = settingsApi.editLiveCounter(key, op);
            broadcast('counters', { bot: r.bot.id, counters });
            return send(res, 200, { ok: true, live: false, counters });
          }
          case 'twitchconnect': {
            if (r.bot.id !== 'livebot') return send(res, 400, { error: 'só o LiveBot' });
            const out = await twitchConnect.connect({ input: body.input, clientSecret: body.clientSecret });
            sys(r, `✎ Twitch conectada com renovação automática (conta ${out.login})${r.proc ? ' — Renascer pra ativar' : ''}`);
            return send(res, 200, { ...out, running: !!r.proc });
          }
          case 'obstest': {
            if (r.bot.id !== 'livebot') return send(res, 400, { error: 'só o LiveBot usa OBS' });
            return send(res, 200, await settingsApi.testObs({ password: body.password }));
          }
          case 'input': {
            if (!r.bot.interactive) return send(res, 400, { error: 'bot não interativo' });
            if (!r.proc) return send(res, 409, { error: 'bot parado' });
            const text = String(body.text || '').replace(/[\r\n]+/g, ' ').slice(0, 2000);
            if (!text.trim()) return send(res, 400, { error: 'vazio' });
            pushLog(r, text, 'in');
            r.proc.stdin.write(`${text}\n`);
            return send(res, 200, { ok: true });
          }
        }
      }
      return send(res, 404, { error: 'ação desconhecida' });
    }

    if (req.method === 'GET') {
      const rel = p === '/' ? 'index.html' : p === '/overlay' ? 'overlay.html' : p === '/pedidos' ? 'pedidos.html' : p.slice(1);
      const file = path.resolve(PUBLIC, rel);
      if (!file.startsWith(PUBLIC + path.sep)) return send(res, 404, 'not found', 'text/plain');
      fs.readFile(file, (err, buf) => {
        if (err) return send(res, 404, 'not found', 'text/plain');
        send(res, 200, buf, MIME[path.extname(file)] || 'application/octet-stream');
      });
      return;
    }

    send(res, 405, { error: 'método' });
  } catch (err) {
    send(res, 400, { error: err.message });
  }
});

/* ─────────────── painel inteiro pelo Tailscale (outros aparelhos teus) ───────────────
 * Se existir a interface tailscale0, o painel também escuta no IP dela (100.x) — só quem está
 * na TUA rede Tailscale chega lá. PAINEL_TAILSCALE=0 desliga. Checa a cada minuto
 * (o Tailscale pode subir depois do painel).
 */
let tsServer = null;
let tsIp = null;
const tsHosts = new Set();
function syncTailscale() {
  if (process.env.PAINEL_TAILSCALE === '0') return;
  const ip = (require('node:os').networkInterfaces().tailscale0 || []).find((i) => i.family === 'IPv4')?.address || null;
  if (ip === tsIp) return;
  if (tsServer) {
    tsServer.close();
    tsServer = null;
  }
  for (const h of tsHosts) ALLOWED_HOSTS.delete(h);
  tsHosts.clear();
  tsIp = ip;
  if (!ip) return;
  const add = (h) => {
    tsHosts.add(h);
    ALLOWED_HOSTS.add(h);
  };
  add(`${ip}:${PORT}`);
  execFile('tailscale', ['status', '--json'], { timeout: 5000 }, (err, out) => {
    try {
      const name = JSON.parse(out).Self.DNSName.replace(/\.$/, '');
      if (name) {
        add(`${name}:${PORT}`);
        add(`${name.split('.')[0]}:${PORT}`);
      }
    } catch {
      /* sem MagicDNS: só pelo IP */
    }
  });
  tsServer = http.createServer(server.listeners('request')[0]);
  tsServer.on('error', (e) => console.error(`✗ Tailscale (${ip}:${PORT}): ${e.message}`));
  tsServer.listen(PORT, ip, () => console.log(`  🔒 Painel pelo Tailscale → http://${ip}:${PORT}`));
}
setTimeout(syncTailscale, 2000).unref();
setInterval(syncTailscale, 60_000).unref();

/* ─────────────── overlay na rede local (OBS noutro PC) ───────────────
 * Servidor separado, SÓ LEITURA: serve /overlay, os fontes e o estado dos
 * contadores. Nada do painel (tokens, ações, bots) passa por aqui.
 *   PAINEL_OVERLAY_PORT=7778  (0 desliga)
 *   No outro PC, fonte Navegador no OBS: http://<IP-deste-PC>:7778/overlay
 */

const OVERLAY_PORT = Number(process.env.PAINEL_OVERLAY_PORT ?? 7778);

function overlayOnly(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: 'só leitura' });
  const p = new URL(req.url, 'http://x').pathname;
  if (p === '/api/overlay/state') return send(res, 200, readLiveState());
  if (p === '/api/overlay/stream') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(`retry: 2000\n\nevent: state\ndata: ${JSON.stringify(readLiveState())}\n\n`);
    overlayClients.add(res);
    const ka = setInterval(() => res.write(': ka\n\n'), 25000);
    req.on('close', () => {
      clearInterval(ka);
      overlayClients.delete(res);
    });
    return;
  }
  let rel = null;
  if (p === '/' || p === '/overlay') rel = 'overlay.html';
  else if (p === '/pedidos') rel = 'pedidos.html';
  else if (/^\/fonts\/[\w.-]+\.woff2$/.test(p)) rel = p.slice(1);
  if (!rel) return send(res, 404, 'not found', 'text/plain');
  fs.readFile(path.join(PUBLIC, rel), (err, buf) => {
    if (err) return send(res, 404, 'not found', 'text/plain');
    send(res, 200, buf, MIME[path.extname(rel)] || 'application/octet-stream');
  });
}

if (OVERLAY_PORT && OVERLAY_PORT !== PORT) {
  const overlayServer = http.createServer(overlayOnly);
  overlayServer.on('error', (err) => console.error(`✗ overlay na rede (porta ${OVERLAY_PORT}): ${err.message}`));
  overlayServer.listen(OVERLAY_PORT, '0.0.0.0', () => {
    const ips = Object.values(require('node:os').networkInterfaces())
      .flat()
      .filter((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('172.'))
      .map((i) => `http://${i.address}:${OVERLAY_PORT}/overlay`);
    console.log(`  📺 Overlay p/ OBS noutro PC → ${ips.join('  ') || `porta ${OVERLAY_PORT}`}`);
  });
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`✗ Porta ${PORT} ocupada — o painel já está aberto? (ou PAINEL_PORT=outra)`);
  } else console.error(err);
  process.exit(1);
});

/* ── live nova na Twitch → zera o que o Knight pediu + Hornet avisa no Discord ── */
async function onLiveStart(stream) {
  const results = {};
  const knight = runners.get('livebot');
  const ls = knightChat.load().liveStart;
  const reset = { counters: ls.resetCounters, requests: ls.resetRequests, thanks: ls.resetThanks };
  if (reset.counters || reset.requests || reset.thanks) {
    try {
      if (knight.proc?.connected) await ipcRequest(knight, { type: 'live-start', reset });
      else settingsApi.resetLiveState(reset);
      const what = Object.entries({ contadores: reset.counters, pedidos: reset.requests, agradecimentos: reset.thanks }).filter(([, v]) => v).map(([k]) => k);
      sys(knight, `🔴 live nova — zerados: ${what.join(', ')}`);
      results.knight = what;
    } catch (err) {
      results.knight = `erro: ${err.message}`;
    }
  }
  const h = runners.get('morgana');
  if (h.status === 'running') {
    try {
      const out = await hornet.call('POST', '/announce-live', { stream });
      const ok = (out.results || []).filter((x) => x.ok).length;
      sys(h, `🔴 live nova — aviso enviado em ${ok} servidor(es)`);
      results.hornet = out.results;
    } catch (err) {
      sys(h, `⚠ live nova, mas não consegui avisar: ${err.message}`);
      results.hornet = `erro: ${err.message}`;
    }
  } else results.hornet = 'Hornet desligada — sem aviso';
  return results;
}
// com o Knight ligado é ele quem renova o token (os dois não disputam o refresh token)
liveWatch.start({ onLiveStart, canRefresh: () => !runners.get('livebot').proc });

if (hornet.ensureToken()) {
  sys(runners.get('morgana'), '🔑 senha da conexão painel ↔ Hornet criada — Renascer a Hornet uma vez pra ativar "Servidores"');
}

server.listen(PORT, HOST, () => {
  const url = `http://${HOST}:${PORT}`;
  console.log(`\n  🕯️  Painel Hallownest → ${url}\n  Ctrl+C fecha o painel (e para os bots locais)\n`);
  pollDocker();
  for (const id of settings.autostart) {
    const r = runners.get(id);
    if (r && r.mode === 'local') start(r);
  }
  if (process.argv.includes('--open')) {
    execFile('xdg-open', [url], () => {});
  }
});

/* ─────────────────────────── saída ─────────────────────────── */

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('\n  A parar bots locais…');
  const locals = [...runners.values()].filter((r) => r.proc);
  for (const r of locals) stopLocal(r);
  for (const r of runners.values()) stopFollower(r);
  await Promise.all(locals.map((r) => waitStopped(r)));
  // docker fica a correr (restart: unless-stopped) — é de propósito
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
