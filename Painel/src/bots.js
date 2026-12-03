/**
 * Definição dos bots + leitura (só leitura) dos dados de cada um.
 * Valores do .env NUNCA saem daqui — só "definido / em falta".
 */

const fs = require('node:fs');
const path = require('node:path');
const { tokenStatus } = require('./twitch-token');
const { appStatus } = require('./discord-app');

const ROOT = path.resolve(__dirname, '..', '..');

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function parseEnv(file) {
  const out = {};
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, '');
    out[m[1]] = v;
  }
  return out;
}

const PLACEHOLDER = /^(|seu_token.*|coloque_.*|cole_.*|troque_.*|xxx+|oauth:)$/i;

function envCheck(dir, required, optional = []) {
  const env = parseEnv(path.join(dir, '.env'));
  if (!env) {
    return {
      exists: false,
      items: [
        ...required.map((k) => ({ key: k, ok: false, required: true })),
        ...optional.map((k) => ({ key: k, ok: false, required: false }))
      ]
    };
  }
  const items = [
    ...required.map((k) => ({ key: k, ok: !PLACEHOLDER.test(env[k] ?? ''), required: true })),
    ...optional.map((k) => ({ key: k, ok: !PLACEHOLDER.test(env[k] ?? ''), required: false }))
  ];
  return { exists: true, items, env };
}

/** Nome escolhido no painel (BOT_NAME no .env do bot) ou o padrão. */
function botName(dir, fallback) {
  const v = (parseEnv(path.join(dir, '.env')) || {}).BOT_NAME;
  return (v && v.trim().slice(0, 32)) || fallback;
}

function fileSize(p) {
  try {
    return fs.statSync(p).size;
  } catch {
    return 0;
  }
}

function todayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/* ─────────────────────────── Morgana ─────────────────────────── */

const morganaDir = path.join(ROOT, 'Morgana');

function morganaInfo() {
  const dataDir = path.join(morganaDir, 'data');
  const check = envCheck(morganaDir, ['DISCORD_TOKEN'], [
    'POKEMON_CHANNEL_ID',
    'BAKERY_CHANNEL_ID',
    'WELCOME_CHANNEL_ID'
  ]);
  const env = check.env || {};
  delete check.env;

  let backups = [];
  try {
    backups = fs
      .readdirSync(path.join(dataDir, 'backups'))
      .filter((f) => /\.(db|json)$/.test(f))
      .sort();
  } catch {
    /* sem backups */
  }

  // métricas: último ficheiro jsonl (hoje, ou o mais recente)
  let metrics = null;
  try {
    const mdir = path.join(dataDir, 'metrics');
    const files = fs.readdirSync(mdir).filter((f) => f.endsWith('.jsonl')).sort();
    const pickFile = files.includes(`${todayKey()}.jsonl`)
      ? `${todayKey()}.jsonl`
      : files[files.length - 1];
    if (pickFile) {
      const lines = fs.readFileSync(path.join(mdir, pickFile), 'utf8').split('\n');
      let commands = 0;
      let errors = 0;
      let lastReady = null;
      const count = new Map();
      const users = new Set();
      for (const l of lines) {
        if (!l.trim()) continue;
        let e;
        try {
          e = JSON.parse(l);
        } catch {
          continue;
        }
        if (e.name === 'system:ready') {
          lastReady = { t: e.t, detail: e.detail };
          continue;
        }
        if (e.kind === 'command') {
          commands += 1;
          if (e.userId) users.add(e.userId);
          count.set(e.name, (count.get(e.name) || 0) + 1);
        }
        if (e.ok === false || e.kind === 'error') errors += 1;
      }
      const top = [...count.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([name, n]) => ({ name, n }));
      metrics = {
        day: pickFile.replace('.jsonl', ''),
        commands,
        errors,
        users: users.size,
        top,
        lastReady
      };
    }
  } catch {
    /* sem métricas */
  }

  return {
    env: check,
    app: appStatus(env),
    db: {
      size: fileSize(path.join(dataDir, 'morgana.db')) + fileSize(path.join(dataDir, 'morgana.db-wal')),
      backups: backups.length,
      lastBackup: backups[backups.length - 1] || null
    },
    metrics
  };
}

/* ─────────────────────────── LiveBot ─────────────────────────── */

const liveDir = path.join(ROOT, 'LiveBot');

function liveInfo() {
  const check = envCheck(liveDir, ['TWITCH_USERNAME', 'TWITCH_OAUTH', 'TWITCH_CHANNEL'], [
    'TWITCH_CLIENT_ID',
    'OBS_PASSWORD',
    'PIX_KEY'
  ]);
  const env = check.env || {};
  delete check.env;
  const s = readJson(path.join(liveDir, 'data', 'state.json'), {}) || {};
  const commands = readJson(path.join(liveDir, 'data', 'commands.json'), {});
  const clientId = (env.TWITCH_CLIENT_ID || '').trim();
  const renewUrl = clientId
    ? 'https://id.twitch.tv/oauth2/authorize?response_type=token' +
      `&client_id=${encodeURIComponent(clientId)}` +
      '&redirect_uri=https://localhost' +
      '&scope=chat:read+chat:edit+moderator:read:followers+moderator:manage:banned_users+moderator:manage:chat_messages' +
      '&force_verify=true'
    : null;
  return {
    env: check,
    token: {
      ...tokenStatus(env),
      renewUrl,
      bot: env.TWITCH_USERNAME || null,
      hasSecret: Boolean((env.TWITCH_CLIENT_SECRET || '').trim()),
      autoRenew: Boolean(clientId && (env.TWITCH_CLIENT_SECRET || '').trim() && (env.TWITCH_REFRESH_TOKEN || '').trim())
    },
    channel: env.TWITCH_CHANNEL ? env.TWITCH_CHANNEL.replace(/^#/, '') : null,
    obs: env.OBS_ENABLED === '1' || env.OBS_ENABLED === 'true',
    state: {
      currentGame: s.currentGame || null,
      playlist: Array.isArray(s.playlist) ? s.playlist : [],
      playlistIndex: s.playlistIndex || 0,
      counters: s.counters || {},
      metaGoal: s.metaGoal || null,
      meta: s.meta || null,
      requests: Array.isArray(s.requests) ? s.requests.slice(0, 20) : [],
      thanks: s.thanks || {},
      visitors: s.visitors ? Object.keys(s.visitors).length : 0,
      brb: !!s.brb,
      updatedAt: s.updatedAt || 0
    },
    customCommands:
      commands && typeof commands === 'object'
        ? Object.keys(commands.commands || commands).length
        : 0
  };
}

/* ─────────────────────────── Quirrel ─────────────────────────── */

const quirrelDir = path.join(ROOT, 'Quirrel');

function quirrelInfo() {
  const check = envCheck(quirrelDir, [], ['XAI_API_KEY', 'USER_NAME']);
  delete check.env;
  const mem = readJson(path.join(quirrelDir, 'data', 'memory.json'), {}) || {};
  let diaryDays = [];
  try {
    diaryDays = fs
      .readdirSync(path.join(quirrelDir, 'data', 'diario'))
      .filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f))
      .map((f) => f.slice(0, 10))
      .sort()
      .reverse();
  } catch {
    /* vazio */
  }
  return {
    env: check,
    ai: check.items.find((i) => i.key === 'XAI_API_KEY')?.ok || false,
    memory: {
      name: mem.name || null,
      chatCount: mem.chatCount || 0,
      lastChatAt: mem.lastChatAt || 0,
      theme: mem.theme || null,
      moodToday: mem.moodByDay?.[todayKey()] ?? null,
      notes: Array.isArray(mem.notes) ? mem.notes.slice(-15) : []
    },
    diaryDays: diaryDays.slice(0, 10)
  };
}

/* ─────────────────────────── registo ─────────────────────────── */

const BOTS = [
  {
    id: 'morgana',
    get name() {
      return botName(morganaDir, 'Morgana');
    },
    kind: 'Discord',
    blurb: 'Economia, padaria, Pokémon, moderação',
    accent: '#E7644D',
    dir: morganaDir,
    cmd: ['node', ['src/index.js']],
    modes: ['local', 'docker'],
    interactive: false,
    settings: true,
    info: morganaInfo
  },
  {
    id: 'livebot',
    get name() {
      return botName(liveDir, 'LiveBot');
    },
    kind: 'Twitch',
    blurb: 'Chat multi-jogo + OBS',
    accent: '#A78BFA',
    dir: liveDir,
    cmd: ['node', ['src/index.js']],
    modes: ['local'],
    interactive: false,
    // linha de status (\r ▸ …) vira painel em vez de log
    statusLine: /^\s*▸\s+/,
    settings: true,
    ipc: true, // canal com o painel (botões de contador)
    info: liveInfo
  },
  {
    id: 'quirrel',
    get name() {
      return botName(quirrelDir, 'Quirrel');
    },
    kind: 'Companhia',
    blurb: 'Conversa, notas, diário, foco',
    accent: '#7FC18A',
    dir: quirrelDir,
    cmd: ['node', ['src/index.js']],
    modes: ['local'],
    interactive: true,
    settings: true,
    quitLine: '/sair',
    info: quirrelInfo
  }
];

module.exports = { BOTS, ROOT, readJson, parseEnv };
