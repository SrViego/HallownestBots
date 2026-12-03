/**
 * Ajustes editáveis pelo painel (todos os bots), guiados por src/schema.js.
 *
 * - Só chaves do schema podem ser escritas (nada de editar o .env inteiro).
 * - Campos "secret" nunca saem do servidor: o navegador só sabe se estão definidos.
 * - Sem .env ainda? É criado a partir do .env.example no primeiro "Salvar".
 * - Escrita atómica (tmp + rename), preserva permissões, comentários e o resto do ficheiro.
 */

const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { ROOT, parseEnv } = require('./bots');
const { SCHEMA } = require('./schema');

const DIRS = {
  morgana: path.join(ROOT, 'Morgana'),
  livebot: path.join(ROOT, 'LiveBot'),
  quirrel: path.join(ROOT, 'Quirrel')
};
const LIVE = DIRS.livebot;
const LIVE_SCENES = path.join(LIVE, 'data', 'obs-scenes.json');

const envFile = (botId) => path.join(DIRS[botId], '.env');

/* ─────────────────────────── escrita do .env ─────────────────────────── */

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

/** Formato que dotenv (Morgana/LiveBot), docker compose e o leitor do Quirrel entendem igual. */
function quoteEnv(v) {
  if (v === '') return '';
  if (/^[A-Za-z0-9_\-.:/@+=,%~]+$/.test(v)) return v;
  if (!v.includes("'")) return `'${v}'`;
  if (!v.includes('"') && !v.includes('\\') && !v.includes('$')) return `"${v}"`;
  throw new Error('o valor não pode ter aspas simples e duplas ao mesmo tempo');
}

function writeAtomic(file, text) {
  let mode = 0o600;
  try {
    mode = fs.statSync(file).mode & 0o777;
  } catch {
    /* ficheiro novo → 600 */
  }
  const tmp = `${file}.painel-${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode });
  fs.renameSync(tmp, file);
}

/** updates: { KEY: 'valor' } grava · { KEY: null } comenta a linha (= não definido) */
function setEnvValues(file, updates, { template } = {}) {
  let raw = '';
  if (fs.existsSync(file)) raw = fs.readFileSync(file, 'utf8');
  else if (template && fs.existsSync(template)) raw = fs.readFileSync(template, 'utf8');
  const lines = raw.split('\n');
  for (const [key, value] of Object.entries(updates)) {
    const activeRe = new RegExp(`^\\s*(export\\s+)?${key}\\s*=`);
    const commentRe = new RegExp(`^\\s*#\\s*${key}\\s*=`);
    const active = lines.findIndex((l) => activeRe.test(l));
    if (value === null) {
      if (active >= 0) lines[active] = `# ${key}=`;
      continue;
    }
    const line = `${key}=${quoteEnv(value)}`;
    if (active >= 0) {
      lines[active] = line;
      continue;
    }
    const commented = lines.findIndex((l) => commentRe.test(l));
    if (commented >= 0) {
      lines[commented] = line;
      continue;
    }
    if (lines.length && lines[lines.length - 1] === '') lines.splice(lines.length - 1, 0, line);
    else lines.push(line);
  }
  writeAtomic(file, lines.join('\n'));
}

/* ─────────────────────────── validação por tipo ─────────────────────────── */

function boolValue(f, raw) {
  if (raw === undefined || raw === '') return f.def;
  if (raw === f.on || (f.on === '1' && raw === 'true') || (f.on === 'true' && raw === '1')) return true;
  if (raw === f.off || (f.off === '0' && raw === 'false') || (f.off === 'false' && raw === '0')) return false;
  return f.def;
}

/** valor vindo do navegador → string pra gravar · null = não definido · undefined = não mexer */
function normalizeField(f, input) {
  if (f.type === 'bool') return input ? f.on : f.off;

  if (f.type === 'secret') {
    if (!input || input.keep) return undefined;
    if (input.clear) {
      if (f.required) throw new Error(`${f.label}: é obrigatório, não dá pra apagar`);
      return null;
    }
    let v = String(input.value ?? '');
    if (f.normalize) v = f.normalize(v);
    v = v.trim();
    if (CONTROL.test(v)) throw new Error(`${f.label}: caracteres inválidos`);
    if (v.length > (f.max || 500)) throw new Error(`${f.label}: longo demais`);
    return v || undefined;
  }

  let v = String(input ?? '');
  if (CONTROL.test(v)) throw new Error(`${f.label}: caracteres inválidos`);
  if (f.normalize) v = f.normalize(v);
  v = v.trim();

  if (v === '') {
    if (f.required) throw new Error(`${f.label}: é obrigatório`);
    return f.keepEmpty ? '' : null;
  }

  switch (f.type) {
    case 'number': {
      const n = Number(v.replace(',', '.'));
      if (!Number.isFinite(n)) throw new Error(`${f.label}: tem de ser um número`);
      if (f.min != null && n < f.min) throw new Error(`${f.label}: mínimo ${f.min}`);
      if (f.max != null && n > f.max) throw new Error(`${f.label}: máximo ${f.max}`);
      return String(Math.round(n * (f.scale || 1)));
    }
    case 'select':
      if (!f.options.some(([val]) => val === v)) throw new Error(`${f.label}: opção inválida`);
      return v;
    case 'snowflake': {
      const ids = v.split(/[\s,]+/).filter(Boolean);
      if (!f.multi && ids.length > 1) throw new Error(`${f.label}: só um ID`);
      if (!ids.every((id) => /^\d{17,20}$/.test(id))) {
        throw new Error(`${f.label}: ID do Discord são só números (17–20 dígitos)`);
      }
      return ids.join(',');
    }
    case 'url':
      if (!(f.ws ? /^wss?:\/\/\S+$/ : /^https?:\/\/\S+$/).test(v)) {
        throw new Error(`${f.label}: tem de começar com ${f.ws ? 'ws://' : 'https://'}`);
      }
      if (v.length > 500) throw new Error(`${f.label}: longo demais`);
      return v;
    default:
      if (v.length > (f.max || 300)) throw new Error(`${f.label}: máximo ${f.max || 300} caracteres`);
      return v;
  }
}

/** valor do .env → o que o navegador mostra */
function displayField(f, raw) {
  if (f.type === 'secret') return { set: !!raw };
  if (f.type === 'bool') return boolValue(f, raw);
  if (raw === undefined) return f.type === 'select' ? f.def ?? '' : '';
  if (f.type === 'number' && f.scale && raw !== '') {
    const n = Number(raw) / f.scale;
    return Number.isFinite(n) ? String(+n.toFixed(2)) : raw;
  }
  return raw;
}

/* ─────────────────────────── cenas OBS (LiveBot) ─────────────────────────── */

function readScenes() {
  try {
    return JSON.parse(fs.readFileSync(LIVE_SCENES, 'utf8'));
  } catch {
    return { brb: 'BRB', live: 'Live', games: {}, gameTextSource: null };
  }
}

const COUNTER_FORMATS = { morte: '💀 {n}', win: '🏆 {n}', hype: '🔥 {n}' };

/** contador com o LiveBot DESLIGADO: edita data/state.json direto */
/** Live nova com o Knight parado: zera o que foi escolhido em Chat → Ao começar a live. */
function resetLiveState({ counters, requests, thanks } = {}) {
  const file = path.join(LIVE, 'data', 'state.json');
  let st = {};
  try {
    st = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    /* estado novo */
  }
  if (counters) st.counters = { morte: 0, win: 0, hype: 0 };
  if (requests) st.requests = [];
  if (thanks) st.thanks = { follow: 0, sub: 0, gift: 0, bits: 0, raid: 0, donation: 0 };
  st.updatedAt = Date.now();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeAtomic(file, JSON.stringify(st, null, 2));
}

/** Fila de pedidos do Knight (bot parado): op 'clear' | 'remove' (at = hora do pedido). */
function editLiveRequests(op, at) {
  const file = path.join(LIVE, 'data', 'state.json');
  let st = {};
  try {
    st = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    /* estado novo */
  }
  const list = Array.isArray(st.requests) ? st.requests : [];
  st.requests = op === 'clear' ? [] : list.filter((r) => r.at !== at);
  st.updatedAt = Date.now();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeAtomic(file, JSON.stringify(st, null, 2));
  return st.requests.length;
}

function editLiveCounter(key, op) {
  const file = path.join(LIVE, 'data', 'state.json');
  let st = {};
  try {
    st = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    /* estado novo */
  }
  st.counters = { morte: 0, win: 0, hype: 0, ...(st.counters || {}) };
  const cur = st.counters[key] || 0;
  st.counters[key] = op === 'reset' ? 0 : Math.max(0, cur + (op === 'inc' ? 1 : -1));
  st.updatedAt = Date.now();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeAtomic(file, JSON.stringify(st, null, 2));
  return st.counters;
}

function cleanName(v, max = 120) {
  const s = String(v ?? '').trim();
  if (CONTROL.test(s)) throw new Error('caracteres inválidos no nome da cena');
  if (s.length > max) throw new Error(`nome de cena com mais de ${max} caracteres`);
  return s;
}

function saveScenes(s) {
  const cur = readScenes();
  const games = {};
  const entries = Object.entries(s.games || {});
  if (entries.length > 100) throw new Error('máximo 100 jogos');
  for (const [g, scene] of entries) {
    const k = cleanName(g, 80).toLowerCase();
    const v = cleanName(scene);
    if (k && v) games[k] = v;
  }
  const counters = {};
  for (const key of ['morte', 'win', 'hype']) {
    const c = s.counters?.[key] || {};
    const source = cleanName(c.source);
    const format = cleanName(c.format, 60) || COUNTER_FORMATS[key];
    if (!format.includes('{n}')) throw new Error(`formato do contador "${key}" precisa ter {n} (onde entra o número)`);
    counters[key] = { source, format };
  }
  const next = {
    ...cur,
    counters,
    brb: cleanName(s.brb) || 'BRB',
    live: cleanName(s.live) || 'Live',
    gameTextSource: cleanName(s.gameTextSource) || null,
    games
  };
  if (JSON.stringify(next) === JSON.stringify(cur)) return false;
  fs.mkdirSync(path.dirname(LIVE_SCENES), { recursive: true });
  writeAtomic(LIVE_SCENES, `${JSON.stringify(next, null, 2)}\n`);
  return true;
}

/* ─────────────────────────── API ─────────────────────────── */

/** schema sem funções (vai pro navegador) */
function publicField(f) {
  // eslint-disable-next-line no-unused-vars
  const { normalize, ...rest } = f;
  return rest;
}

function getSettings(botId) {
  const groups = SCHEMA[botId];
  if (!groups) return null;
  const file = envFile(botId);
  const exists = fs.existsSync(file);
  const env = (exists && parseEnv(file)) || {};
  const out = {
    envExists: exists,
    hasExample: fs.existsSync(path.join(DIRS[botId], '.env.example')),
    groups: groups.map((g) => ({
      ...g,
      fields: g.fields.map((f) => ({ ...publicField(f), value: displayField(f, env[f.key]) }))
    }))
  };
  if (botId === 'livebot') {
    const sc = readScenes();
    out.scenes = {
      brb: sc.brb || '',
      live: sc.live || '',
      gameTextSource: sc.gameTextSource || '',
      games: sc.games && typeof sc.games === 'object' ? sc.games : {},
      counters: Object.fromEntries(
        Object.entries(COUNTER_FORMATS).map(([k, f]) => [
          k,
          { source: sc.counters?.[k]?.source || '', format: sc.counters?.[k]?.format || f }
        ])
      )
    };
  }
  return out;
}

function saveSettings(botId, body) {
  const groups = SCHEMA[botId];
  if (!groups) throw new Error('este bot não tem ajustes');
  const fields = new Map(groups.flatMap((g) => g.fields).map((f) => [f.key, f]));
  const file = envFile(botId);
  const before = parseEnv(file) || {};

  const updates = {};
  const errors = [];
  for (const [key, input] of Object.entries(body.env || {})) {
    const f = fields.get(key);
    if (!f) throw new Error(`campo não permitido: ${key}`);
    try {
      const v = normalizeField(f, input);
      if (v === undefined) continue;
      if (v === null ? before[key] === undefined : before[key] === v) continue;
      updates[key] = v;
    } catch (err) {
      errors.push(err.message);
    }
  }
  if (errors.length) throw new Error(errors.join(' · '));

  const envChanged = Object.keys(updates).length > 0;
  if (envChanged) {
    setEnvValues(file, updates, { template: path.join(DIRS[botId], '.env.example') });
  }
  const scenesChanged = botId === 'livebot' && body.scenes ? saveScenes(body.scenes) : false;

  return { ok: true, envChanged, scenesChanged, changed: Object.keys(updates), needsRestart: envChanged };
}

/** Liga ao OBS só para testar e listar cenas / fontes de texto. */
async function testObs({ password } = {}) {
  const env = parseEnv(envFile('livebot')) || {};
  const url = env.OBS_URL || 'ws://127.0.0.1:4455';
  const pass = password != null && password !== '' ? String(password) : env.OBS_PASSWORD || '';
  let OBS;
  try {
    const req = createRequire(path.join(LIVE, 'package.json'));
    const mod = req('obs-websocket-js');
    OBS = mod.default || mod;
  } catch {
    return { ok: false, error: 'obs-websocket-js não instalado no LiveBot (npm install na pasta LiveBot)' };
  }
  const obs = new OBS();
  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 5000));
  try {
    await Promise.race([obs.connect(url, pass || undefined, { rpcVersion: 1 }), timeout]);
    const [ver, scenes, inputs] = await Promise.all([
      obs.call('GetVersion'),
      obs.call('GetSceneList'),
      obs.call('GetInputList')
    ]);
    return {
      ok: true,
      url,
      version: ver.obsVersion,
      current: scenes.currentProgramSceneName,
      scenes: scenes.scenes.map((s) => s.sceneName).reverse(),
      textSources: inputs.inputs.filter((i) => /^text_/.test(i.inputKind)).map((i) => i.inputName)
    };
  } catch (err) {
    const code = err?.code;
    const msg = String(err?.message || err);
    let error = msg;
    if (code === 4009 || /auth/i.test(msg)) error = 'Senha errada (ou autenticação desligada no OBS).';
    else if (/ECONNREFUSED|timeout|1006|closed/i.test(msg) || code === 1006) {
      error = `OBS não respondeu em ${url}. Ele está aberto, com o servidor WebSocket ativado?`;
    }
    return { ok: false, error };
  } finally {
    try {
      await obs.disconnect();
    } catch {
      /* ignora */
    }
  }
}

module.exports = { getSettings, saveSettings, testObs, editLiveCounter, editLiveRequests, resetLiveState, quoteEnv, setEnvValues, normalizeField, displayField };
