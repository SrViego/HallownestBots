/* 🕯️ Painel Hallownest — front-end (sem framework) */
'use strict';

const $ = (s) => document.querySelector(s);
const state = {
  bots: new Map(), // id → resumo do servidor
  logs: new Map(), // id → [{id,t,stream,text}]
  selected: null,
  tab: 'ecos'
};
const LOG_MAX = 1500;

/* ─────────────────────────── util ─────────────────────────── */

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function ago(t) {
  if (!t) return '—';
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}min`;
  return `${Math.floor(h / 24)}d`;
}
function bytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`;
}
const hhmmss = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour12: false });
const STATUS_TXT = {
  running: 'desperto',
  stopped: 'em repouso',
  starting: 'despertando…',
  stopping: 'indo ao banco…',
  crashed: 'sucumbiu'
};
const vessel = (status) => `<span class="vessel ${status}" title="${STATUS_TXT[status] || status}"><i></i></span>`;
const emblem = (id, cls = '') =>
  `<svg class="emblem ${cls}" aria-hidden="true"><use href="#emb-${id}"/></svg>`;

async function api(path, body) {
  const opt = body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : {};
  const res = await fetch(path, opt);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

/* ─────────────────────────── ANSI → HTML ─────────────────────────── */

const BASIC = ['#1d1f21', '#e06c75', '#98c379', '#e5c07b', '#61afef', '#c678dd', '#56b6c2', '#d8d4cc',
  '#5c6370', '#ff7b86', '#b5e890', '#ffd68a', '#82c4ff', '#de9bff', '#7fdbe6', '#ffffff'];
function xterm(n) {
  if (n < 16) return BASIC[n];
  if (n < 232) {
    n -= 16;
    const v = [0, 95, 135, 175, 215, 255];
    return `rgb(${v[Math.floor(n / 36)]},${v[Math.floor(n / 6) % 6]},${v[n % 6]})`;
  }
  const g = 8 + (n - 232) * 10;
  return `rgb(${g},${g},${g})`;
}

function ansiToHtml(input) {
  let out = '';
  let st = { fg: null, b: false, d: false, i: false, u: false };
  let open = false;
  const flush = () => {
    if (open) out += '</span>';
    open = false;
    const css = [];
    if (st.fg) css.push(`color:${st.fg}`);
    if (st.b) css.push('font-weight:700');
    if (st.d) css.push('opacity:.6');
    if (st.i) css.push('font-style:italic');
    if (st.u) css.push('text-decoration:underline');
    if (css.length) {
      out += `<span style="${css.join(';')}">`;
      open = true;
    }
  };
  // eslint-disable-next-line no-control-regex
  const re = /\x1b\[([0-9;]*)m/g;
  let last = 0;
  let m;
  while ((m = re.exec(input))) {
    out += esc(input.slice(last, m.index));
    last = re.lastIndex;
    const codes = (m[1] || '0').split(';').map(Number);
    for (let k = 0; k < codes.length; k++) {
      const c = codes[k];
      if (c === 0) st = { fg: null, b: false, d: false, i: false, u: false };
      else if (c === 1) st.b = true;
      else if (c === 2) st.d = true;
      else if (c === 3) st.i = true;
      else if (c === 4) st.u = true;
      else if (c === 22) st.b = st.d = false;
      else if (c === 23) st.i = false;
      else if (c === 24) st.u = false;
      else if (c >= 30 && c <= 37) st.fg = BASIC[c - 30];
      else if (c >= 90 && c <= 97) st.fg = BASIC[c - 90 + 8];
      else if (c === 39) st.fg = null;
      else if (c === 38 && codes[k + 1] === 5) { st.fg = xterm(codes[k + 2]); k += 2; }
      else if (c === 38 && codes[k + 1] === 2) { st.fg = `rgb(${codes[k + 2]},${codes[k + 3]},${codes[k + 4]})`; k += 4; }
      else if (c === 48 && codes[k + 1] === 5) k += 2;
      else if (c === 48 && codes[k + 1] === 2) k += 4;
    }
    flush();
  }
  out += esc(input.slice(last));
  if (open) out += '</span>';
  // eslint-disable-next-line no-control-regex
  out = out.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
  // **negrito** (Quirrel usa markdown leve)
  return out.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
}
// eslint-disable-next-line no-control-regex
const stripAnsi = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');

/* ─────────────────────────── lista de bots ─────────────────────────── */

function renderList() {
  const nav = $('#botList');
  nav.innerHTML = '';
  for (const b of state.bots.values()) {
    const el = document.createElement('button');
    el.className = 'botcard';
    el.dataset.bot = b.id;
    el.setAttribute('aria-current', String(b.id === state.selected));
    el.dataset.id = b.id;
    const up = b.status === 'running' ? ` · ${ago(b.startedAt)}` : '';
    const tv = b.info?.token ? tokenView(b.info.token) : null;
    const warn = tv?.alert ? `<div class="card-alert ${tv.cls}">⚠ ${esc(tv.alert)}</div>` : '';
    el.innerHTML = `
      ${emblem(b.id)}
      <div class="row"><span class="name">${esc(b.name)}</span><span class="kind">${esc(b.kind)}</span></div>
      <div class="blurb">${esc(b.blurb)}</div>
      <div class="meta">${vessel(b.status)}${STATUS_TXT[b.status] || b.status}${up}${b.mode === 'docker' ? ' · docker' : ''}</div>${warn}`;
    el.onclick = () => select(b.id);
    nav.appendChild(el);
  }
}

/* ─────────────────────────── detalhe ─────────────────────────── */

function renderHead() {
  const b = state.bots.get(state.selected);
  if (!b) return;
  const d = $('#detail');
  d.dataset.bot = b.id;
  $('#dDot').className = `vessel ${b.status}`;
  $('#dDot').title = STATUS_TXT[b.status] || b.status;
  $('#dEmblem').querySelector('use').setAttribute('href', `#emb-${b.id}`);
  $('#dName').textContent = b.name;
  const bits = [STATUS_TXT[b.status] || b.status];
  if (b.status === 'running') bits.push(`há ${ago(b.startedAt)}`);
  if (b.pid) bits.push(`pid ${b.pid}`);
  if (b.status === 'crashed' && b.exitCode != null) bits.push(`código ${b.exitCode}`);
  bits.push(b.kind);
  $('#dSub').textContent = bits.join(' · ');

  const busy = b.status === 'starting' || b.status === 'stopping';
  const on = b.status === 'running';
  $('#dStart').disabled = on || busy;
  $('#dStop').disabled = (!on && b.status !== 'starting') || b.status === 'stopping';
  $('#dRestart').disabled = !on;

  $('#modeWrap').hidden = b.modes.length < 2;
  $('#dMode').value = b.mode;
  $('#dMode').disabled = on || busy;
  $('#dAuto').checked = !!b.autostart;
  $('#dAuto').parentElement.hidden = b.mode !== 'local';

  const sl = $('#dStatusLine');
  sl.hidden = !b.statusLine;
  if (b.statusLine) sl.innerHTML = ansiToHtml(b.statusLine);

  $('#tabs').hidden = !b.hasSettings;
  const srvTab = document.querySelector('.tab[data-tab="servidores"]');
  srvTab.hidden = b.id !== 'morgana';
  if (!b.hasSettings && state.tab !== 'ecos') showTab('ecos');
  if (b.id !== 'morgana' && state.tab === 'servidores') showTab('ecos');
  document.querySelector('.tab[data-tab="chat"]').hidden = b.id !== 'livebot';
  if (b.id !== 'livebot' && state.tab === 'chat') showTab('ecos');

  const chat = $('#chat');
  chat.hidden = !b.interactive;
  $('#quick').hidden = !b.interactive;
  $('#chatInput').disabled = !on;
  chat.querySelector('button').disabled = !on;
  $('#chatInput').placeholder = on
    ? `Fala com o ${b.name}… (/ajuda para comandos)`
    : `${b.name} repousa — desperte-o para conversar`;
}

function envCard(env) {
  if (!env) return '';
  if (!env.items.length && env.exists) return '';
  const rows = env.items
    .map((i) => {
      const cls = i.ok ? 's-ok' : i.required ? 's-no' : 's-opt';
      const txt = i.ok ? '✓ definido' : i.required ? '✗ em falta' : '— vazio';
      return `<div class="envitem"><span>${esc(i.key)}</span><span class="${cls}">${txt}</span></div>`;
    })
    .join('');
  return `<div class="card"><h3>.env</h3>${
    env.exists
      ? ''
      : env.items.some((i) => i.required)
        ? '<p class="note" style="color:var(--err)">Sem arquivo .env — copie o .env.example.</p>'
        : '<p class="note">Sem .env (opcional).</p>'
  }${rows}<p class="note">Os valores nunca saem do PC nem aparecem aqui.</p></div>`;
}

function inviteCard(a, name = 'o bot', live = null) {
  if (!a || a.state === 'missing') return '';
  if (a.state === 'checking') return '<div class="card"><h3>Convite</h3><p class="note">perguntando ao Discord…</p></div>';
  if (a.state === 'invalid') {
    return `<div class="card token bad"><h3>Convite</h3><p class="note bad">O Discord recusou o token da ${esc(name)}. Gere outro no Developer Portal → Bot → Reset Token e cole em Ajustes.</p></div>`;
  }
  if (a.state !== 'ok') return `<div class="card"><h3>Convite</h3><p class="note">Não deu pra falar com o Discord (${esc(a.error)}).</p></div>`;
  // conectada agora = os intents com certeza estão ligados (o Discord recusa a conexão sem eles)
  const off = live?.ready ? [] : a.intents.filter((i) => !i.on);
  if (live?.ready) a = { ...a, guilds: live.guilds };
  return `<div class="card"><h3>Convite</h3>
    <dl class="kv">
      <dt>App</dt><dd>${esc(a.name)}</dd>
      <dt>Servidores</dt><dd>${a.guilds ?? '—'}</dd>
      <dt>Público</dt><dd>${a.botPublic ? '✓ qualquer um pode adicionar' : '<span class="muted">só você</span>'}</dd>
    </dl>
    ${off.length ? `<p class="note bad">⚠ Desligado no portal: ${off.map((i) => esc(i.name)).join(' · ')} — a ${esc(name)} precisa.</p>` : ''}
    ${a.requireCodeGrant ? '<p class="note bad">⚠ "Requires OAuth2 Code Grant" está ligado — desligue, senão o convite falha.</p>' : ''}
    <div class="inline" style="margin-top:10px">
      <button type="button" class="btn small" data-copy="${esc(a.inviteUrl)}">copiar convite</button>
      <a class="btn small ghost" href="${esc(a.portalUrl)}" target="_blank" rel="noopener noreferrer">abrir portal</a>
    </div>
    <details class="renew" ${a.botPublic ? '' : 'open'}><summary>como deixar pública</summary>
      <ol class="steps">
        <li>Abra o portal → aba <b>Bot</b>.</li>
        <li>Ligue <b>Public Bot</b>. Deixe <b>Requires OAuth2 Code Grant</b> desligado.</li>
        <li>Em <b>Privileged Gateway Intents</b>, ligue <b>Server Members</b> e <b>Message Content</b>.</li>
        <li>Salve. Quem tiver o link de convite pode adicionar a ${esc(name)}; cada servidor configura os canais com <code>!config</code>.</li>
        <li>Pra os comandos <code>/</code> aparecerem em todo servidor: Ajustes → Discord → registrar <b>global</b>.</li>
      </ol>
      <p class="note">Acima de 100 servidores o Discord pede verificação do bot e aprovação desses dois acessos.</p>
    </details>
  </div>`;
}

function infoMorgana(b) {
  const i = b.info || {};
  const m = i.metrics;
  const docker = b.docker?.length
    ? `<div class="card"><h3>Containers</h3><ul class="list">${b.docker
        .map((s) => `<li><span>${esc(s.service)}</span><span class="m">${esc(s.state)}${s.health ? ` · ${esc(s.health)}` : ''}</span></li>`)
        .join('')}</ul></div>`
    : '';
  const metrics = m
    ? `<div class="card"><h3>Métricas · ${esc(m.day)}</h3>
        <div class="stats">
          <div class="stat"><b>${m.commands}</b><span>comandos</span></div>
          <div class="stat"><b>${m.users}</b><span>pessoas</span></div>
          <div class="stat"><b style="color:${m.errors ? 'var(--err)' : 'inherit'}">${m.errors}</b><span>erros</span></div>
        </div>
        ${m.top.length ? `<ul class="list" style="margin-top:10px">${m.top.map((t) => `<li><span>${esc(t.name)}</span><span class="m">${t.n}×</span></li>`).join('')}</ul>` : ''}
        ${m.lastReady ? `<p class="note">Último login: ${esc(m.lastReady.detail || '')} · há ${ago(m.lastReady.t)}</p>` : ''}
      </div>`
    : '<div class="card"><h3>Métricas</h3><p class="note">Sem métricas ainda.</p></div>';
  return `${inviteCard(i.app, b.name, b.status === 'running' ? i.live : null)}${docker}${metrics}
    <div class="card"><h3>Dados</h3><dl class="kv">
      <dt>SQLite</dt><dd>${bytes(i.db?.size)}</dd>
      <dt>Backups</dt><dd>${i.db?.backups ?? 0}</dd>
    </dl></div>
    ${envCard(i.env)}`;
}

/** dias que faltam pro token da Twitch → { cls, big, small, alert } */
function tokenView(t) {
  if (!t || t.state === 'missing') return { cls: 'bad', big: '—', small: 'sem token', alert: 'sem token' };
  if (t.autoRenew && t.state !== 'error') {
    return t.state === 'invalid'
      ? { cls: 'warn', big: '↻', small: 'renova sozinho quando o LiveBot liga' }
      : { cls: 'ok', big: '↻', small: 'renova sozinho — não precisa fazer nada' };
  }
  if (t.state === 'checking') return { cls: '', big: '…', small: 'perguntando à Twitch' };
  if (t.state === 'error') return { cls: 'warn', big: '?', small: `não deu pra verificar (${t.error})` };
  if (t.state === 'invalid') {
    return { cls: 'bad', big: '✗', small: 'expirado ou inválido — gere outro', alert: 'token expirou' };
  }
  if (!t.expiresAt) return { cls: 'ok', big: '∞', small: 'não expira' };
  const ms = t.expiresAt - Date.now();
  const days = Math.floor(ms / 86400000);
  const date = new Date(t.expiresAt).toLocaleDateString('pt-BR');
  if (ms <= 0) return { cls: 'bad', big: '0', small: 'venceu', alert: 'token expirou' };
  if (days < 1) {
    const h = Math.max(1, Math.floor(ms / 3600000));
    return { cls: 'bad', big: `${h}h`, small: `vence hoje (${date})`, alert: `token vence em ${h}h` };
  }
  const cls = days <= 3 ? 'bad' : days <= 7 ? 'warn' : 'ok';
  return {
    cls,
    big: String(days),
    small: `${days === 1 ? 'dia' : 'dias'} · vence em ${date}`,
    alert: days <= 7 ? `token vence em ${days}d` : null
  };
}

function tokenCard(t) {
  const v = tokenView(t);
  const issues = [];
  if (t?.state === 'ok') {
    if (t.loginMatch === false) issues.push(`o token é da conta <b>${esc(t.login)}</b>, não de ${esc(t.bot || '?')}`);
    if (t.clientMatch === false) issues.push('o token é de outro app (Client ID diferente)');
    if (t.missingScopes?.length) issues.push(`faltam permissões: ${t.missingScopes.map(esc).join(', ')}`);
  }
  const renew = t?.renewUrl
    ? `<a class="btn small ghost" href="${esc(t.renewUrl)}" target="_blank" rel="noopener noreferrer">gerar token novo</a>`
    : '';
  const showRenew = (v.cls !== 'ok' || issues.length || t?.missingModScopes?.length) && !t?.autoRenew;
  const auto = t?.autoRenew
    ? ''
    : `<details class="renew auto"><summary>✦ ligar renovação automática</summary>
      <ol class="steps">
        ${t?.hasSecret ? '' : `<li>No app (dev.twitch.tv/console → Gerenciar) clique <b>Novo segredo</b> e cole aqui:
          <input class="tw-secret mono" type="password" autocomplete="off" placeholder="Client Secret"></li>`}
        <li><button type="button" class="btn small" data-tw="open">abrir autorização</button> — <b>logado na conta ${esc(t?.bot || 'do bot')}</b> (aba anônima).</li>
        <li>Autorize. Na página de erro, copie a barra de endereço inteira e cole:
          <input class="tw-input mono" autocomplete="off" placeholder="https://localhost/?code=…"></li>
        <li><button type="button" class="btn small primary" data-tw="connect">conectar</button> <span class="tw-msg note"></span></li>
      </ol>
      <p class="note">Faz uma vez só. Depois o LiveBot renova o token sozinho, pra sempre.</p>
    </details>`;
  return `<div class="card token ${v.cls}"><h3>Token da Twitch</h3>
    <div class="token-row"><b class="token-days">${esc(v.big)}</b><span>${esc(v.small)}${t?.login ? `<br><i>conta ${esc(t.login)}</i>` : ''}</span></div>
    ${issues.length ? `<p class="note bad">⚠ ${issues.join(' · ')}</p>` : ''}
    ${t?.state === 'ok' && t.missingModScopes?.length ? '<p class="note warnbox">🛡 Pra moderação automática (aba Chat) funcionar, autorize de novo: o token atual não pode banir nem apagar mensagens.</p>' : ''}
    ${renew ? `<details class="renew" ${showRenew ? 'open' : ''}><summary>como renovar</summary>
      <ol class="steps">
        <li>Abra o link <b>logado na conta ${esc(t.bot || 'do bot')}</b> (aba anônima ajuda).</li>
        <li>Autorize. A página vai dar erro — normal.</li>
        <li>Copie da barra de endereço o trecho depois de <code>access_token=</code>.</li>
        <li>Cole em <b>Ajustes → Token do bot</b>, salve e renasça.</li>
      </ol>${renew}</details>` : ''}
    ${auto}
  </div>`;
}

function infoLive(b) {
  const i = b.info || {};
  const s = i.state || {};
  const c = s.counters || {};
  const t = s.thanks || {};
  const g = s.metaGoal;
  const pct = g && g.target ? Math.min(100, Math.round((g.current / g.target) * 100)) : 0;
  const playlist = s.playlist?.length
    ? `<div class="chips">${s.playlist
        .map((x) => `<span class="chip ${s.currentGame && x.toLowerCase() === s.currentGame.toLowerCase() ? 'cur' : ''}">${esc(x)}</span>`)
        .join('')}</div>`
    : '<p class="note">Sem roteiro. No chat: <code>!setlista A | B</code></p>';
  const thanks = Object.entries(t).filter(([, v]) => v);
  return `${tokenCard(i.token)}
    <div class="card"><h3>Live ${i.channel ? `· #${esc(i.channel)}` : ''}</h3>
      <dl class="kv">
        <dt>Jogo</dt><dd>${esc(s.currentGame || '—')}${s.brb ? ' · <span style="color:var(--warn)">BRB</span>' : ''}</dd>
        <dt>OBS</dt><dd>${i.obs ? 'ligado' : '<span class="muted">desligado</span>'}</dd>
        <dt>Visitantes</dt><dd>${s.visitors || 0}</dd>
        <dt>Comandos custom</dt><dd>${i.customCommands || 0}</dd>
      </dl>
      <div style="margin-top:10px">${playlist}</div>
    </div>
    <div class="card"><h3>Contadores</h3>
      <div class="stats">
        ${[['morte', '💀 mortes'], ['win', '🏆 wins'], ['hype', '🔥 hype']]
          .map(
            ([k, label]) => `<div class="stat ctr-stat"><b>${c[k] || 0}</b><span>${label}</span>
          <div class="ctr">
            <button type="button" data-ctr="${k}" data-op="dec" aria-label="${label} menos um" ${c[k] ? '' : 'disabled'}>−</button>
            <button type="button" data-ctr="${k}" data-op="inc" aria-label="${label} mais um" class="plus">+</button>
          </div>
          <button type="button" class="ctr-reset" data-ctr="${k}" data-op="reset" title="zerar ${label}" ${c[k] ? '' : 'disabled'}>zerar</button>
        </div>`
          )
          .join('')}
      </div>
      <p class="note">${b.status === 'running' ? 'Vale na hora no chat e no OBS.' : 'Bot em repouso — salva no arquivo e vale quando ele despertar.'} No chat continua: <code>!morte</code> · <code>!win</code> · <code>!hype</code></p>
    </div>
    ${g ? `<div class="card"><h3>${esc(g.label || 'Meta')}</h3>
      <div style="display:flex;justify-content:space-between"><span>${g.current}/${g.target} ${esc(g.unit || '')}</span><span class="muted">${pct}%</span></div>
      <div class="bar"><i style="width:${pct}%"></i></div></div>` : ''}
    <div class="card"><h3>Pedidos (${s.requests?.length || 0})</h3>${
      s.requests?.length
        ? `<ul class="list req-list">${s.requests
            .map((r) => `<li><span>${esc(r.text)}</span><span class="m">${esc(r.user)}<button type="button" class="req-x" data-req="remove" data-at="${Number(r.at) || 0}" title="tirar este pedido" aria-label="tirar o pedido ${esc(r.text)}">✕</button></span></li>`)
            .join('')}</ul>
          <div class="inline" style="margin-top:10px"><button type="button" class="btn small ghost" data-req="clear">zerar pedidos</button></div>`
        : '<p class="note">Fila vazia.</p>'
    }</div>
    ${thanks.length ? `<div class="card"><h3>Agradecimentos</h3><dl class="kv">${thanks.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl></div>` : ''}
    ${envCard(i.env)}`;
}

const MOOD = ['', '😞 pesado', '😕 meh', '😐 ok', '🙂 bom', '😄 ótimo'];
function infoQuirrel(b) {
  const i = b.info || {};
  const m = i.memory || {};
  return `
    <div class="card"><h3>Memória</h3><dl class="kv">
      <dt>Nome</dt><dd>${esc(m.name || '—')}</dd>
      <dt>Conversas</dt><dd>${m.chatCount}</dd>
      <dt>Última</dt><dd>${m.lastChatAt ? `há ${ago(m.lastChatAt)}` : '—'}</dd>
      <dt>Humor hoje</dt><dd>${m.moodToday ? MOOD[m.moodToday] : '—'}</dd>
      <dt>Cérebro</dt><dd>${i.ai ? 'Grok / xAI' : 'local'}</dd>
    </dl></div>
    <div class="card"><h3>Notas (${m.notes?.length || 0})</h3>${
      m.notes?.length
        ? `<ul class="list">${m.notes.map((n) => `<li><span>${esc(n.text)}</span><span class="m">#${n.id}</span></li>`).join('')}</ul>`
        : '<p class="note">Sem notas. <code>/lembra …</code></p>'
    }</div>
    <div class="card"><h3>Diário</h3>${
      i.diaryDays?.length
        ? `<div class="chips">${i.diaryDays.map((d) => `<button class="chip btn small ghost" data-cmd="/diario ver ${esc(d)}">${esc(d)}</button>`).join('')}</div>`
        : '<p class="note">Ainda vazio. <code>/diario texto</code></p>'
    }</div>
    ${envCard(i.env)}`;
}

function renderInfo() {
  const b = state.bots.get(state.selected);
  if (!b) return;
  const el = $('#info');
  const html = b.info?.error
    ? `<div class="card"><p class="note">Erro a ler dados: ${esc(b.info.error)}</p></div>`
    : b.id === 'morgana'
      ? infoMorgana(b)
      : b.id === 'livebot'
        ? infoLive(b)
        : b.id === 'quirrel'
          ? infoQuirrel(b)
          : envCard(b.info?.env);
  if (el.innerHTML === html) return;
  // não redesenhar no meio da digitação (ex.: Client Secret / código da Twitch)
  if (el.contains(document.activeElement) && document.activeElement.matches('input, textarea, select')) return;
  // guarda o que estava aberto/digitado: o redesenho a cada 5 s fechava os <details> ("como deixar pública"…)
  const key = (d) => d.querySelector('summary')?.textContent.trim();
  const was = new Map([...el.querySelectorAll('details')].map((d) => [key(d), d.open]));
  const typed = new Map([...el.querySelectorAll('input[class]')].filter((i) => i.value).map((i) => [i.className, i.value]));
  const scroll = el.scrollTop;
  el.innerHTML = html;
  for (const d of el.querySelectorAll('details')) {
    if (was.has(key(d))) d.open = was.get(key(d));
  }
  for (const i of el.querySelectorAll('input[class]')) if (typed.has(i.className)) i.value = typed.get(i.className);
  el.scrollTop = scroll;
}

const QUICK = ['/oi', '/status', '/notas', '/humor semana', '/lembretes', '/citacao', '/mapa', '/foco 25', '/foco off', '/historico'];
function renderQuick() {
  $('#quick').innerHTML = QUICK.map((c) => `<button class="btn small ghost" data-cmd="${esc(c)}">${esc(c)}</button>`).join('');
}

/* ─────────────────────────── console ─────────────────────────── */

/* pilha de erro do Java (Lavalink): "… |     at com.x.Y(Z.java:1)" / "… common frames omitted" */
const STACK = /\|\s+(?:at [\w$.<>/-]+\(|\.\.\. \d+ (?:common frames omitted|more)|Caused by: |Suppressed: )|^[\w.-]+\s+\|\s*$/;
function lineMatches(l) {
  const f = $('#filter').value.trim().toLowerCase();
  if (!$('#showStack').checked && STACK.test(l.text)) return false;
  if ($('#onlyErr').checked && l.stream !== 'err' && !/erro|error|✗|fail/i.test(l.text)) return false;
  if (f && !stripAnsi(l.text).toLowerCase().includes(f)) return false;
  return true;
}
function lineEl(l) {
  const d = document.createElement('div');
  d.className = `l ${l.stream}`;
  d.innerHTML = `<span class="ts">${hhmmss(l.t)}</span><span class="tx">${ansiToHtml(l.text)}</span>`;
  return d;
}
function renderConsole() {
  const box = $('#console');
  const logs = (state.logs.get(state.selected) || []).filter(lineMatches);
  box.innerHTML = '';
  if (!logs.length) {
    const b = state.bots.get(state.selected);
    box.innerHTML = b?.status === 'running'
      ? '<div class="empty"><p>O silêncio ecoa…<small>ainda sem saída</small></p></div>'
      : `<div class="empty"><p>${esc(b?.name || 'O bot')} repousa no banco.<small>Desperte-o para ouvir os ecos.</small></p></div>`;
    return;
  }
  const frag = document.createDocumentFragment();
  for (const l of logs.slice(-800)) frag.appendChild(lineEl(l));
  box.appendChild(frag);
  if ($('#follow').checked) box.scrollTop = box.scrollHeight;
}
function appendLine(botId, l) {
  const arr = state.logs.get(botId) || [];
  if (arr.length && arr[arr.length - 1].id >= l.id) return; // duplicado
  arr.push(l);
  if (arr.length > LOG_MAX) arr.splice(0, arr.length - LOG_MAX);
  state.logs.set(botId, arr);
  if (botId !== state.selected || !lineMatches(l)) return;
  const box = $('#console');
  box.querySelector('.empty')?.remove();
  box.appendChild(lineEl(l));
  while (box.childElementCount > 800) box.firstChild.remove();
  if ($('#follow').checked) box.scrollTop = box.scrollHeight;
}

/* ─────────────────────────── dados ─────────────────────────── */

async function refreshBots() {
  const list = await api('/api/bots');
  for (const b of list) state.bots.set(b.id, b);
  if (!state.selected) {
    const fromHash = location.hash.slice(1).split(':')[0];
    const saved = localGet('painel.sel');
    state.selected = state.bots.has(fromHash) ? fromHash : state.bots.has(saved) ? saved : list[0]?.id;
  }
  renderList();
  renderHead();
  renderInfo();
}

async function loadLogs(id) {
  const logs = await api(`/api/bots/${id}/logs`);
  state.logs.set(id, logs);
}

async function loadAllLogs() {
  await Promise.all([...state.bots.keys()].map(loadLogs));
  renderConsole();
}

function select(id) {
  const changed = state.selected !== id;
  if (changed && state.tab === 'servidores' && typeof confirmLeave === 'function') {
    if (!confirmLeave()) return;
    if (id !== 'morgana' && SRV.detail) SRV.draft = JSON.parse(JSON.stringify(SRV.detail.settings));
  }
  if (changed && state.tab === 'chat' && typeof knConfirmLeave === 'function') {
    if (!knConfirmLeave()) return;
    if (id !== 'livebot' && KN.orig) KN.draft = JSON.parse(JSON.stringify(KN.orig));
  }
  state.selected = id;
  if (changed && state.tab === 'ajustes') {
    if (state.bots.get(id)?.hasSettings) loadSettings();
    else showTab('ecos');
  }
  localSet('painel.sel', id);
  history.replaceState(null, '', `#${id}${state.tab === 'ecos' ? '' : `:${state.tab}`}`);
  renderList();
  renderHead();
  renderInfo();
  renderConsole();
  if (state.bots.get(id)?.interactive) $('#chatInput').focus();
}

function localGet(k) {
  try { return localStorage.getItem(k); } catch { return null; }
}
function localSet(k, v) {
  try { localStorage.setItem(k, v); } catch { /* ignora */ }
}

/* ─────────────────────────── SSE ─────────────────────────── */

function connect() {
  const es = new EventSource('/api/events');
  es.onopen = async () => {
    $('#conn').textContent = 'ligado · 127.0.0.1';
    $('#conn').style.color = '';
    try {
      await refreshBots();
      await loadAllLogs();
    } catch { /* tenta de novo no próximo ciclo */ }
  };
  es.onerror = () => {
    $('#conn').textContent = 'sem ligação ao painel — a tentar de novo…';
    $('#conn').style.color = 'var(--err)';
  };
  es.addEventListener('log', (e) => {
    const d = JSON.parse(e.data);
    appendLine(d.bot, d);
  });
  es.addEventListener('status', (e) => {
    const d = JSON.parse(e.data);
    const b = state.bots.get(d.id);
    if (!b) return;
    Object.assign(b, d);
    renderList();
    if (d.id === state.selected) {
      renderHead();
      if (!(state.logs.get(d.id) || []).length) renderConsole();
    }
    // dados mudam quando o bot para/arranca
    setTimeout(() => refreshBots().catch(() => {}), 800);
  });
  es.addEventListener('statusline', (e) => {
    const d = JSON.parse(e.data);
    const b = state.bots.get(d.bot);
    if (!b) return;
    b.statusLine = d.line;
    if (d.bot === state.selected) renderHead();
  });
  es.addEventListener('modlog', (e) => {
    const d = JSON.parse(e.data);
    if (typeof knModlog === 'function') knModlog(d.entry);
  });
  es.addEventListener('counters', (e) => {
    const d = JSON.parse(e.data);
    const st = state.bots.get(d.bot)?.info?.state;
    if (!st) return;
    st.counters = d.counters;
    if (d.bot === state.selected) renderInfo();
  });
  es.addEventListener('docker', (e) => {
    const d = JSON.parse(e.data);
    const b = state.bots.get(d.bot);
    if (b) b.docker = d.services;
  });
  es.addEventListener('cleared', (e) => {
    const d = JSON.parse(e.data);
    state.logs.set(d.bot, []);
    if (d.bot === state.selected) renderConsole();
  });
}

/* ─────────────────────────── ações ─────────────────────────── */

async function act(action, body = {}) {
  const id = state.selected;
  try {
    await api(`/api/bots/${id}/${action}`, body);
  } catch (err) {
    alert(err.message);
  }
}

$('#dStart').onclick = () => act('start');
$('#dStop').onclick = () => act('stop');
$('#dRestart').onclick = () => act('restart');
$('#clearLog').onclick = () => act('clear');
$('#dMode').onchange = async (e) => {
  await act('mode', { mode: e.target.value });
  refreshBots().catch(() => {});
};
$('#dAuto').onchange = async (e) => {
  await act('autostart', { on: e.target.checked });
  refreshBots().catch(() => {});
};
$('#filter').oninput = renderConsole;
$('#onlyErr').onchange = renderConsole;
$('#follow').onchange = () => {
  if ($('#follow').checked) $('#console').scrollTop = $('#console').scrollHeight;
};

/* ─────────────────────────── ajustes ─────────────────────────── */

const form = $('#settings');
let current = null; // { botId, fields: Map(key → {f, el, orig}), secrets: Map(key → {set, clear}) }

function showTab(t) {
  if (state.tab === 'servidores' && t !== 'servidores' && typeof confirmLeave === 'function' && !confirmLeave()) return;
  if (state.tab === 'chat' && t !== 'chat' && typeof knConfirmLeave === 'function' && !knConfirmLeave()) return;
  state.tab = t;
  document.querySelectorAll('.tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
  form.hidden = t !== 'ajustes';
  $('.console-wrap').hidden = t !== 'ecos';
  $('#servers').hidden = t !== 'servidores';
  $('#knight').hidden = t !== 'chat';
  const wide = t === 'servidores' || t === 'chat';
  $('#info').hidden = wide;
  document.querySelector('.grid').classList.toggle('wide', wide);
  const b = state.bots.get(state.selected);
  if (b) history.replaceState(null, '', `#${b.id}${t === 'ecos' ? '' : `:${t}`}`);
  if (t === 'ajustes') loadSettings();
  else if (t === 'servidores') loadServers();
  else if (t === 'chat') loadChat();
  else renderConsole();
}
document.querySelectorAll('.tab').forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
$('#showStack').onchange = () => renderConsole();

function setMsg(el, text, kind = '') {
  el.className = `${el.id === 'obsResult' ? 'obs-result' : 'save-msg'} ${kind}`;
  el.textContent = text;
}

function fieldEl(f) {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  const req = f.required ? ' <b class="req" title="obrigatório">*</b>' : '';
  const help = f.help ? `<small>${esc(f.help)}</small>` : '';
  const id = `f_${f.key}`;

  if (f.type === 'bool') {
    wrap.innerHTML = `<label class="switch"><input type="checkbox" id="${id}"><span class="track"><i></i></span><span>${esc(f.label)}</span></label>${help}`;
    const el = wrap.querySelector('input');
    el.checked = !!f.value;
    return { wrap, el, orig: !!f.value };
  }

  if (f.type === 'secret') {
    wrap.innerHTML = `<label for="${id}">${esc(f.label)}${req}</label>
      <div class="inline">
        <input id="${id}" type="password" autocomplete="new-password" spellcheck="false">
        <button type="button" class="btn small ghost" data-act="show">ver</button>
        <button type="button" class="btn small ghost" data-act="clear" ${f.value.set && !f.required ? '' : 'hidden'}>apagar</button>
      </div>${help}`;
    const el = wrap.querySelector('input');
    el.placeholder = f.value.set ? '•••••••• guardado — deixe vazio pra manter' : 'ainda não definido';
    const sec = { set: f.value.set, clear: false };
    wrap.querySelector('[data-act="show"]').onclick = (e) => {
      el.type = el.type === 'password' ? 'text' : 'password';
      e.target.textContent = el.type === 'password' ? 'ver' : 'esconder';
    };
    wrap.querySelector('[data-act="clear"]').onclick = (e) => {
      sec.clear = true;
      el.value = '';
      el.placeholder = 'será apagado ao salvar';
      e.target.hidden = true;
    };
    el.oninput = () => {
      if (el.value) sec.clear = false;
    };
    return { wrap, el, sec };
  }

  if (f.type === 'select') {
    wrap.innerHTML = `<label for="${id}">${esc(f.label)}${req}</label><select id="${id}">${f.options
      .map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`)
      .join('')}</select>${help}`;
    const el = wrap.querySelector('select');
    el.value = f.value ?? '';
    if (el.selectedIndex < 0) el.value = f.def ?? '';
    return { wrap, el, orig: el.value };
  }

  wrap.innerHTML = `<label for="${id}">${esc(f.label)}${req}</label><input id="${id}" spellcheck="false">${help}`;
  const el = wrap.querySelector('input');
  if (f.type === 'number') el.inputMode = 'decimal';
  if (f.type === 'snowflake') {
    el.inputMode = 'numeric';
    el.classList.add('mono');
  }
  if (f.type === 'url') el.type = 'url';
  if (f.placeholder) el.placeholder = f.placeholder;
  if (f.max) el.maxLength = f.max;
  el.value = f.value ?? '';
  return { wrap, el, orig: el.value };
}

function gameRow(game = '', scene = '') {
  const row = document.createElement('div');
  row.className = 'grow';
  row.innerHTML = `
    <input class="g-game" placeholder="jogo (como no !setjogo)" maxlength="80" aria-label="Jogo">
    <span class="arrow">→</span>
    <input class="g-scene" list="dlScenes" placeholder="cena no OBS" maxlength="120" aria-label="Cena">
    <button type="button" class="btn small ghost" aria-label="Remover">✕</button>`;
  row.querySelector('.g-game').value = game;
  row.querySelector('.g-scene').value = scene;
  row.querySelector('button').onclick = () => row.remove();
  return row;
}

async function loadSettings() {
  const id = state.selected;
  let s;
  try {
    s = await api(`/api/bots/${id}/settings`);
  } catch (err) {
    setMsg($('#saveMsg'), err.message, 'bad');
    return;
  }
  if (id !== state.selected) return;
  current = { botId: id, fields: new Map() };

  const banner = $('#setBanner');
  banner.hidden = s.envExists;
  banner.textContent = s.hasExample
    ? 'Este bot ainda não tem .env — ao salvar, ele é criado a partir do .env.example.'
    : 'Este bot ainda não tem .env — ao salvar, ele é criado.';

  const box = $('#setGroups');
  box.innerHTML = '';
  for (const g of s.groups) {
    const sec = document.createElement(g.advanced ? 'details' : 'section');
    sec.className = `set-group${g.advanced ? ' adv' : ''}`;
    sec.innerHTML = g.advanced ? `<summary><h3>${esc(g.title)}</h3></summary>` : `<h3>${esc(g.title)}</h3>`;
    if (g.note) sec.insertAdjacentHTML('beforeend', `<p class="note">${esc(g.note)}</p>`);
    let more = null;
    for (const f of g.fields) {
      const r = fieldEl(f);
      current.fields.set(f.key, { f, ...r });
      if (f.advanced && !g.advanced) {
        if (!more) {
          more = document.createElement('details');
          more.className = 'more';
          more.innerHTML = '<summary>mais opções</summary>';
        }
        more.appendChild(r.wrap);
      } else sec.appendChild(r.wrap);
    }
    if (more) sec.appendChild(more);
    box.appendChild(sec);
  }

  const sc = $('#obsScenes');
  sc.hidden = !s.scenes;
  if (s.scenes) ovUpdate();
  if (s.scenes) {
    form.sc_brb.value = s.scenes.brb;
    form.sc_live.value = s.scenes.live;
    form.sc_text.value = s.scenes.gameTextSource;
    const gbox = $('#games');
    gbox.innerHTML = '';
    for (const [g, scn] of Object.entries(s.scenes.games)) gbox.appendChild(gameRow(g, scn));
    if (!gbox.childElementCount) gbox.appendChild(gameRow());
    for (const k of ['morte', 'win', 'hype']) {
      form[`ct_${k}_src`].value = s.scenes.counters?.[k]?.source || '';
      form[`ct_${k}_fmt`].value = s.scenes.counters?.[k]?.format || '';
    }
  }
  setMsg($('#saveMsg'), '');
  setMsg($('#obsResult'), '');
}

 /* ── montador do overlay ── */
const OV_KEY = 'painel.overlay';
function ovRead() {
  const o = { c: [], rotulo: true, jogo: false, tema: 'hallownest', dir: 'h', tam: 1 };
  for (const el of document.querySelectorAll('[data-ov]')) {
    const k = el.dataset.ov;
    if (k === 'c') {
      if (el.checked) o.c.push(el.value);
    } else if (el.type === 'checkbox') o[k] = el.checked;
    else o[k] = el.value;
  }
  if (!o.c.length) o.c = ['morte'];
  return o;
}
function ovUrl(o, demo) {
  const p = new URLSearchParams({ c: o.c.join(','), tema: o.tema });
  if (!o.rotulo) p.set('rotulo', '0');
  if (o.jogo) p.set('jogo', '1');
  if (o.dir !== 'h') p.set('dir', o.dir);
  if (Number(o.tam) !== 1) p.set('tam', o.tam);
  if (demo) p.set('demo', '1');
  return `${location.origin}/overlay?${p}`;
}
let ovTimer = null;
function ovUpdate() {
  const o = ovRead();
  try { localStorage.setItem(OV_KEY, JSON.stringify(o)); } catch { /* ignora */ }
  $('#ovUrl').value = ovUrl(o);
  $('#ovTamV').textContent = `${Number(o.tam).toFixed(1)}×`;
  // tamanho sugerido pra fonte de navegador
  const n = o.c.length;
  const each = 190 * o.tam;
  const w = Math.ceil((o.dir === 'h' ? n * each + 40 : each + 60) + 20);
  const h = Math.ceil((o.dir === 'h' ? 100 * o.tam : n * 92 * o.tam) + (o.jogo ? 34 * o.tam : 0) + 10);
  $('#ovW').textContent = w;
  $('#ovH').textContent = h;
  clearTimeout(ovTimer);
  ovTimer = setTimeout(() => {
    const f = $('#ovFrame');
    f.style.height = `${Math.min(h, 420)}px`;
    f.src = ovUrl(o, true);
  }, 150);
}
(() => {
  try {
    const saved = JSON.parse(localStorage.getItem(OV_KEY) || 'null');
    if (saved) {
      for (const el of document.querySelectorAll('[data-ov]')) {
        const k = el.dataset.ov;
        if (k === 'c') el.checked = saved.c.includes(el.value);
        else if (el.type === 'checkbox') el.checked = !!saved[k];
        else if (saved[k] != null) el.value = saved[k];
      }
    }
  } catch { /* ignora */ }
  for (const el of document.querySelectorAll('[data-ov]')) el.addEventListener('input', ovUpdate);
})();
document.querySelectorAll('[data-demo]').forEach((b) => {
  b.onclick = () => $('#ovFrame').contentWindow?.postMessage({ type: 'overlay-demo', key: b.dataset.demo, op: b.dataset.op }, location.origin);
});
$('#ovCopy').onclick = async () => {
  const inp = $('#ovUrl');
  try {
    await navigator.clipboard.writeText(inp.value);
  } catch {
    inp.select();
    document.execCommand('copy');
  }
  $('#ovCopy').textContent = 'copiado ✓';
  setTimeout(() => ($('#ovCopy').textContent = 'copiar link'), 1500);
};

$('#addGame').onclick = () => $('#games').appendChild(gameRow()).querySelector('input').focus();
$('#setReset').onclick = loadSettings;

$('#obsTest').onclick = async () => {
  const out = $('#obsResult');
  const btn = $('#obsTest');
  btn.disabled = true;
  setMsg(out, 'chamando o OBS…');
  try {
    const typed = current?.fields.get('OBS_PASSWORD')?.el.value || '';
    const r = await api(`/api/bots/${state.selected}/obstest`, { password: typed });
    if (!r.ok) return setMsg(out, `✗ ${r.error}`, 'bad');
    $('#dlScenes').innerHTML = r.scenes.map((x) => `<option value="${esc(x)}">`).join('');
    $('#dlText').innerHTML = r.textSources.map((x) => `<option value="${esc(x)}">`).join('');
    setMsg(out, `✓ OBS ${r.version} respondeu · ${r.scenes.length} cenas · ${r.textSources.length} fontes de texto · agora: ${r.current}`, 'ok');
    const all = new Set(r.scenes);
    const miss = [form.sc_brb.value, form.sc_live.value, ...[...document.querySelectorAll('.g-scene')].map((i) => i.value)]
      .filter((x) => x && !all.has(x));
    if (miss.length) setMsg($('#saveMsg'), `⚠ Não existem no OBS: ${[...new Set(miss)].join(', ')}`, 'bad');
  } catch (err) {
    setMsg(out, `✗ ${err.message}`, 'bad');
  } finally {
    btn.disabled = false;
  }
};

form.onsubmit = async (e) => {
  e.preventDefault();
  if (!current) return;
  const msg = $('#saveMsg');
  const env = {};
  for (const [key, x] of current.fields) {
    if (x.f.type === 'secret') {
      if (x.el.value) env[key] = { value: x.el.value };
      else if (x.sec.clear) env[key] = { clear: true };
    } else if (x.f.type === 'bool') {
      if (x.el.checked !== x.orig) env[key] = x.el.checked;
    } else if (x.el.value !== x.orig) env[key] = x.el.value;
  }
  // checagens rápidas no navegador (o servidor valida tudo de novo)
  for (const [, x] of current.fields) {
    const empty = x.f.type === 'secret' ? !x.el.value && (!x.sec.set || x.sec.clear) : x.f.type !== 'bool' && !x.el.value.trim();
    if (x.f.required && empty) {
      setMsg(msg, `${x.f.label} é obrigatório.`, 'bad');
      x.el.focus();
      return;
    }
  }
  const obsOn = current.fields.get('OBS_ENABLED');
  const obsPw = current.fields.get('OBS_PASSWORD');
  if (obsOn?.el.checked && obsPw && !obsPw.el.value && (!obsPw.sec.set || obsPw.sec.clear)) {
    setMsg(msg, 'Pra ligar o OBS, coloque a senha do WebSocket.', 'bad');
    obsPw.el.focus();
    return;
  }
  const body = { env };
  if (!$('#obsScenes').hidden) {
    const games = {};
    for (const row of document.querySelectorAll('#games .grow')) {
      const g = row.querySelector('.g-game').value.trim();
      const scn = row.querySelector('.g-scene').value.trim();
      if (g && scn) games[g] = scn;
    }
    const counters = {};
    for (const k of ['morte', 'win', 'hype']) {
      counters[k] = { source: form[`ct_${k}_src`].value, format: form[`ct_${k}_fmt`].value };
    }
    body.scenes = { brb: form.sc_brb.value, live: form.sc_live.value, gameTextSource: form.sc_text.value, games, counters };
  }

  $('#setSave').disabled = true;
  try {
    const r = await api(`/api/bots/${state.selected}/settings`, body);
    await loadSettings();
    if (!r.envChanged && !r.scenesChanged) setMsg(msg, 'Nada mudou.');
    else if (r.needsRestart && r.running) {
      setMsg(msg, 'Salvo. Vale depois de renascer → ', 'ok');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn small';
      b.textContent = 'Renascer agora';
      b.onclick = () => {
        act('restart');
        setMsg(msg, 'Renascendo…', 'ok');
      };
      msg.appendChild(b);
    } else if (r.needsRestart) setMsg(msg, 'Salvo. Vale quando o bot despertar.', 'ok');
    else setMsg(msg, 'Salvo — as cenas já valem.', 'ok');
    refreshBots().catch(() => {});
  } catch (err) {
    setMsg(msg, `✗ ${err.message}`, 'bad');
  } finally {
    $('#setSave').disabled = false;
  }
};

/* ── link do overlay da fila de pedidos ── */
$('#pedUrl').value = `${location.origin}/pedidos?n=3`;
$('#pedCopy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('#pedUrl').value);
    $('#pedCopy').textContent = 'copiado ✓';
  } catch {
    prompt('Copie o link:', $('#pedUrl').value);
  }
};

/* ─────────────────────────── reinos (tema) ─────────────────────────── */

const REALM_SUB = { hallownest: 'Santuário dos bots', pharloom: 'A cidadela da seda' };
function setRealm(r) {
  if (!REALM_SUB[r]) r = 'hallownest';
  document.documentElement.dataset.realm = r;
  $('#realmSub').textContent = REALM_SUB[r];
  $('h1').textContent = r === 'pharloom' ? 'Pharloom' : 'Hallownest';
  document.querySelectorAll('.realm-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.realm === r)));
  localSet('painel.reino', r);
  motes.recolor();
}
document.querySelectorAll('.realm-btn').forEach((b) => (b.onclick = () => setRealm(b.dataset.realm)));

/* ─────────────────────────── partículas de luz ─────────────────────────── */

const motes = (() => {
  const cv = $('#motes');
  const ctx = cv.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let rgb = '210,228,255';
  let parts = [];
  let w = 0;
  let h = 0;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const spawn = (anywhere) => ({
    x: Math.random() * w,
    y: anywhere ? Math.random() * h : h + 10,
    r: 0.6 + Math.random() * 1.8,
    vy: 0.12 + Math.random() * 0.35,
    drift: Math.random() * Math.PI * 2,
    a: 0.15 + Math.random() * 0.55
  });
  function resize() {
    w = cv.width = innerWidth * dpr;
    h = cv.height = innerHeight * dpr;
    const n = Math.round(Math.min(90, (innerWidth * innerHeight) / 18000));
    parts = Array.from({ length: n }, () => spawn(true));
  }
  function frame(t) {
    ctx.clearRect(0, 0, w, h);
    for (const p of parts) {
      if (!still) {
        p.y -= p.vy * dpr;
        p.x += Math.sin(t / 2400 + p.drift) * 0.25 * dpr;
        if (p.y < -10) Object.assign(p, spawn(false));
      }
      const tw = 0.6 + 0.4 * Math.sin(t / 900 + p.drift * 3);
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 5 * dpr);
      g.addColorStop(0, `rgba(${rgb},${p.a * tw})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * 5 * dpr, 0, Math.PI * 2);
      ctx.fill();
    }
    if (!still && !document.hidden) requestAnimationFrame(frame);
  }
  addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !still) requestAnimationFrame(frame);
  });
  resize();
  requestAnimationFrame(frame);
  return {
    recolor() {
      rgb = getComputedStyle(document.documentElement).getPropertyValue('--mote').trim() || rgb;
      if (still) requestAnimationFrame(frame);
    }
  };
})();

$('#startAll').onclick = async () => {
  for (const b of state.bots.values()) {
    if (b.status !== 'running' && b.status !== 'starting') {
      await api(`/api/bots/${b.id}/start`, {}).catch(() => {});
    }
  }
};
$('#stopAll').onclick = async () => {
  if (!confirm('Mandar todos os bots descansar (parar)?')) return;
  for (const b of state.bots.values()) {
    if (b.status === 'running' || b.status === 'starting') {
      await api(`/api/bots/${b.id}/stop`, {}).catch(() => {});
    }
  }
};

const chatHist = [];
let histIdx = -1;
async function sendChat(text) {
  if (!text.trim()) return;
  chatHist.unshift(text);
  histIdx = -1;
  try {
    await api(`/api/bots/${state.selected}/input`, { text });
  } catch (err) {
    alert(err.message);
  }
  // notas/diário/humor podem ter mudado
  setTimeout(() => refreshBots().catch(() => {}), 600);
}
$('#chat').onsubmit = (e) => {
  e.preventDefault();
  const inp = $('#chatInput');
  const text = inp.value;
  inp.value = '';
  $('#follow').checked = true;
  sendChat(text);
};
$('#chatInput').onkeydown = (e) => {
  if (e.key === 'ArrowUp' && chatHist.length) {
    histIdx = Math.min(chatHist.length - 1, histIdx + 1);
    e.target.value = chatHist[histIdx];
    e.preventDefault();
  } else if (e.key === 'ArrowDown') {
    histIdx = Math.max(-1, histIdx - 1);
    e.target.value = histIdx >= 0 ? chatHist[histIdx] : '';
    e.preventDefault();
  }
};
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-tw]');
  if (!b) return;
  const card = b.closest('.card');
  const msg = card.querySelector('.tw-msg');
  if (b.dataset.tw === 'open') {
    try {
      const r = await api(`/api/bots/livebot/twitchauth`);
      window.open(r.url, '_blank', 'noopener');
    } catch (err) {
      alert(err.message);
    }
    return;
  }
  b.disabled = true;
  msg.textContent = 'conectando…';
  msg.className = 'tw-msg note';
  try {
    const r = await api(`/api/bots/livebot/twitchconnect`, {
      input: card.querySelector('.tw-input')?.value || '',
      clientSecret: card.querySelector('.tw-secret')?.value || ''
    });
    msg.textContent = `✓ conectado como ${r.login}.${r.running ? ' Renasça o LiveBot pra ativar.' : ''}`;
    msg.className = 'tw-msg note ok';
    setTimeout(() => refreshBots().catch(() => {}), 1500);
  } catch (err) {
    msg.textContent = `✗ ${err.message}`;
    msg.className = 'tw-msg note bad';
  } finally {
    b.disabled = false;
  }
});

document.addEventListener('click', async (e) => {
  const c = e.target.closest('[data-copy]');
  if (!c) return;
  try {
    await navigator.clipboard.writeText(c.dataset.copy);
    c.textContent = 'copiado ✓';
  } catch {
    prompt('Copie o link:', c.dataset.copy);
  }
});

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-ctr]');
  if (!btn) return;
  const { ctr: key, op } = btn.dataset;
  if (op === 'reset' && !confirm(`Zerar ${key === 'morte' ? 'as mortes' : key === 'win' ? 'os wins' : 'o hype'}?`)) return;
  btn.disabled = true;
  try {
    await api(`/api/bots/${state.selected}/counter`, { key, op });
  } catch (err) {
    alert(err.message);
  } finally {
    btn.disabled = false;
  }
});

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-req]');
  if (!btn) return;
  const op = btn.dataset.req;
  const n = state.bots.get('livebot')?.info?.state?.requests?.length || 0;
  if (op === 'clear' && !confirm(`Zerar a fila de pedidos (${n})?`)) return;
  btn.disabled = true;
  try {
    await api('/api/bots/livebot/requests', { op, at: Number(btn.dataset.at) || undefined });
    await refreshBots();
  } catch (err) {
    alert(err.message);
    btn.disabled = false;
  }
});

document.addEventListener('click', (e) => {
  const cmd = e.target.closest('[data-cmd]')?.dataset.cmd;
  if (!cmd) return;
  const b = state.bots.get(state.selected);
  if (b?.status !== 'running') return alert(`Inicia o ${b?.name} primeiro.`);
  sendChat(cmd);
});

window.addEventListener('hashchange', () => {
  const id = location.hash.slice(1).split(':')[0];
  if (state.bots.has(id) && id !== state.selected) select(id);
});

/* ─────────────────────────── arranque ─────────────────────────── */

setRealm(document.documentElement.dataset.realm);
renderQuick();
refreshBots()
  .then(() => {
    if (location.hash.endsWith(':ajustes') && state.bots.get(state.selected)?.hasSettings) showTab('ajustes');
    if (location.hash.endsWith(':servidores') && state.selected === 'morgana') showTab('servidores');
    if (location.hash.endsWith(':chat') && state.selected === 'livebot') showTab('chat');
    return loadAllLogs();
  })
  .catch(() => {});
connect();
setInterval(() => {
  refreshBots().catch(() => {});
}, 5000);
