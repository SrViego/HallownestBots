/* 🕯️ Painel Hallownest — Hornet › Servidores (configuração por servidor, estilo dashboard)
 * Usa $, esc, api, state, showTab, act do app.js (scripts clássicos partilham o escopo global).
 */
'use strict';

const SRV = {
  status: null, // { ready, tag, guilds } | { error, code }
  guilds: null,
  gid: null,
  detail: null, // resposta de GET /api/hornet/guilds/:id
  draft: null, // cópia editável de detail.settings
  section: 'geral',
  busy: false
};

const SECTIONS = [
  ['geral', 'Visão geral'],
  ['boasvindas', 'Boas-vindas'],
  ['saida', 'Saída'],
  ['cargos', 'Cargos automáticos'],
  ['niveis', 'Níveis e XP'],
  ['comandos', 'Comandos'],
  ['personalizados', 'Comandos próprios'],
  ['automod', 'Moderação automática'],
  ['logs', 'Registro de eventos'],
  ['punicoes', 'Punições'],
  ['live', 'Live na Twitch'],
  ['reacao', 'Cargos por reação'],
  ['sorteios', 'Sorteios'],
  ['extras', 'Canais e extras']
];

const CATEGORY = {
  util: 'Utilidades',
  economy: 'Economia',
  social: 'Social',
  fun: 'Diversão',
  pokemon: 'Pokémon',
  padaria: 'Padaria',
  admin: 'Administração',
  moderation: 'Moderação',
  misc: 'Outros'
};

const VARS = {
  member: ['{user}', '{user.name}', '{user.tag}', '{server}', '{members}'],
  level: ['{user}', '{user.name}', '{level}', '{server}'],
  punish: ['{user.name}', '{server}', '{action}', '{reason}'],
  cmd: ['{user}', '{user.name}', '{server}', '{members}']
};

/* ─────────────────────────── util ─────────────────────────── */

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
function getPath(o, p) {
  return p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
}
function setPath(o, p, v) {
  const ks = p.split('.');
  const last = ks.pop();
  const t = ks.reduce((a, k) => (a[k] ??= {}), o);
  t[last] = v;
}
/** Formulário ativo: os controles (sw, num, txt…) leem/gravam aqui. Servidores e Chat do Knight trocam. */
const FORM_SRV = { draft: () => SRV.draft, changed: () => updateSaveBar() };
let FORM = FORM_SRV;
const val = (p) => getPath(FORM.draft(), p);
function put(p, v) {
  setPath(FORM.draft(), p, v);
  FORM.changed();
}

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}

/* ─────────────────────────── controles ─────────────────────────── */

function field(label, control, help) {
  return el('div', { class: 'field' }, label ? el('label', {}, label) : null, control, help ? el('small', {}, help) : null);
}

function sw(path, label, help, onChange) {
  const input = el('input', { type: 'checkbox' });
  input.checked = !!val(path);
  input.onchange = () => {
    put(path, input.checked);
    onChange?.(input.checked);
  };
  return el('div', { class: 'field' }, el('label', { class: 'switch' }, input, el('span', { class: 'track' }, el('i')), el('span', {}, label)), help ? el('small', {}, help) : null);
}

function num(path, label, { min = 0, max = 9999, help, suffix } = {}) {
  const input = el('input', { type: 'number', min, max, step: 1, inputmode: 'numeric' });
  input.value = val(path);
  input.oninput = () => {
    const n = Math.round(Number(input.value));
    if (Number.isFinite(n)) put(path, Math.min(max, Math.max(min, n)));
  };
  return field(label, suffix ? el('div', { class: 'inline' }, input, el('span', { class: 'muted' }, suffix)) : input, help);
}

function insertAtCursor(input, text) {
  const s = input.selectionStart ?? input.value.length;
  const e = input.selectionEnd ?? s;
  input.value = input.value.slice(0, s) + text + input.value.slice(e);
  input.selectionStart = input.selectionEnd = s + text.length;
  input.focus();
  input.dispatchEvent(new Event('input'));
}

function txt(path, label, { max = 1000, area = false, placeholder, help, vars, rows = 4, onInput } = {}) {
  const input = area ? el('textarea', { rows, maxlength: max, placeholder }) : el('input', { maxlength: max, placeholder });
  input.value = val(path) ?? '';
  input.spellcheck = true;
  const count = el('span', { class: 'count' });
  const upd = () => (count.textContent = `${input.value.length}/${max}`);
  upd();
  input.oninput = () => {
    put(path, input.value);
    upd();
    onInput?.();
  };
  const chips = vars
    ? el('div', { class: 'varchips' }, el('span', { class: 'muted' }, 'inserir:'), ...vars.map((v) => el('button', { type: 'button', class: 'vchip', onclick: () => insertAtCursor(input, v) }, v)))
    : null;
  return el('div', { class: 'field' }, label ? el('label', {}, label) : null, input, el('div', { class: 'field-foot' }, chips, area ? count : null), help ? el('small', {}, help) : null);
}

function colorInput(path, label) {
  const picker = el('input', { type: 'color', class: 'color' });
  const hex = el('input', { class: 'mono hex', maxlength: 7 });
  picker.value = hex.value = val(path) || '#e7644d';
  picker.oninput = () => {
    hex.value = picker.value;
    put(path, picker.value);
    renderPreview();
  };
  hex.oninput = () => {
    if (/^#[0-9a-f]{6}$/i.test(hex.value)) {
      picker.value = hex.value.toLowerCase();
      put(path, hex.value.toLowerCase());
      renderPreview();
    }
  };
  return field(label, el('div', { class: 'inline color-row' }, picker, hex));
}

/** canais agrupados por categoria (optgroup), filtrados por tipo */
function channelOptions(types) {
  const d = SRV.detail;
  const cats = d.channels.filter((c) => c.type === 'category').sort((a, b) => a.position - b.position);
  const pick = d.channels.filter((c) => types.includes(c.type)).sort((a, b) => a.position - b.position);
  const prefix = (c) => (c.type === 'voice' ? '🔊 ' : c.type === 'category' ? '' : '#');
  const opt = (c) => el('option', { value: c.id }, `${prefix(c)}${c.name}${c.canSend === false ? '  (sem permissão)' : ''}`);
  const out = [];
  const loose = pick.filter((c) => !c.parentId || !cats.some((k) => k.id === c.parentId));
  out.push(...loose.map(opt));
  for (const k of cats) {
    const inside = pick.filter((c) => c.parentId === k.id);
    if (inside.length) out.push(el('optgroup', { label: k.name.toUpperCase() }, ...inside.map(opt)));
  }
  return out;
}

const chName = (id) => SRV.detail.channels.find((c) => c.id === id)?.name;
const roleOf = (id) => SRV.detail.roles.find((r) => r.id === id);

/**
 * Select de canal. Valores especiais: env (null = padrão do .env), off (false), none (null).
 */
function chSel(path, label, { types = ['text', 'announce'], env, off, none = '— nenhum —', help, onChange } = {}) {
  const s = el('select');
  if (env) {
    const envId = SRV.detail.envChannels?.[env];
    const fallback = env === 'welcome' || env === 'goodbye' ? 'padrão (canal do sistema do servidor)' : '— não definido —';
    s.append(el('option', { value: '__null' }, envId ? `padrão do .env (#${chName(envId) || envId})` : fallback));
  } else s.append(el('option', { value: '__null' }, none));
  if (off) s.append(el('option', { value: '__off' }, 'desligado'));
  s.append(...channelOptions(types));
  const cur = val(path);
  s.value = cur === false ? '__off' : cur || '__null';
  if (s.selectedIndex < 0) {
    s.append(el('option', { value: cur }, `(canal apagado: ${cur})`));
    s.value = cur;
  }
  s.onchange = () => {
    put(path, s.value === '__null' ? null : s.value === '__off' ? false : s.value);
    onChange?.(s.value);
  };
  return field(label, s, help);
}

function roleOptions(assignableOnly) {
  return SRV.detail.roles
    .filter((r) => !r.managed)
    .map((r) => el('option', { value: r.id, disabled: assignableOnly && !r.assignable ? true : null }, `@${r.name}${assignableOnly && !r.assignable ? '  (acima da Hornet)' : ''}`));
}

function roleSel(value, onChange, { assignableOnly = true, none = '— escolher cargo —' } = {}) {
  const s = el('select', {}, el('option', { value: '' }, none), ...roleOptions(assignableOnly));
  s.value = value || '';
  s.onchange = () => onChange(s.value || null);
  return s;
}

function roleChip(id, onRemove) {
  const r = roleOf(id);
  const style = r?.color ? `--chip:${r.color}` : null;
  return el('span', { class: `rchip${r ? '' : ' gone'}`, style }, r ? `@${r.name}` : `(cargo apagado)`, el('button', { type: 'button', 'aria-label': 'remover', onclick: onRemove }, '✕'));
}

/** Lista de cargos ou canais com chips + seletor pra adicionar. */
function multi(path, label, kind, { max = 50, help, assignableOnly = false, types = ['text', 'announce', 'forum', 'category'] } = {}) {
  const box = el('div', { class: 'multi' });
  const draw = () => {
    box.innerHTML = '';
    const list = val(path) || [];
    for (const id of list) {
      const rm = () => {
        put(path, list.filter((x) => x !== id));
        draw();
      };
      if (kind === 'role') box.append(roleChip(id, rm));
      else {
        const c = SRV.detail.channels.find((x) => x.id === id);
        box.append(el('span', { class: `rchip${c ? '' : ' gone'}` }, c ? `${c.type === 'category' ? '▸ ' : '#'}${c.name}` : '(canal apagado)', el('button', { type: 'button', 'aria-label': 'remover', onclick: rm }, '✕')));
      }
    }
    if (list.length >= max) return;
    const add = kind === 'role'
      ? el('select', { class: 'add' }, el('option', { value: '' }, '+ adicionar cargo'), ...roleOptions(assignableOnly))
      : el('select', { class: 'add' }, el('option', { value: '' }, '+ adicionar canal'), ...channelOptions(types));
    for (const o of add.querySelectorAll('option')) if (list.includes(o.value)) o.disabled = true;
    add.onchange = () => {
      if (!add.value) return;
      put(path, [...list, add.value]);
      draw();
    };
    box.append(add);
  };
  draw();
  return field(label, box, help);
}

function wordsArea(path, label, { help, placeholder } = {}) {
  const t = el('textarea', { rows: 4, placeholder, spellcheck: 'false' });
  t.value = (val(path) || []).join('\n');
  t.oninput = () =>
    put(
      path,
      [...new Set(t.value.split(/[\n,]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))]
    );
  return field(label, t, help || 'Um por linha (ou separados por vírgula).');
}

function selectField(path, label, options, { help, onChange } = {}) {
  const s = el('select', {}, ...options.map(([v, l]) => el('option', { value: v }, l)));
  s.value = val(path);
  s.onchange = () => {
    put(path, s.value);
    onChange?.(s.value);
  };
  return field(label, s, help);
}

function group(title, ...kids) {
  return el('section', { class: 'set-group' }, el('h3', {}, title), ...kids);
}
function note(html, cls = '') {
  return el('p', { class: `note ${cls}`, html });
}
function warnIf(cond, text) {
  return cond ? el('p', { class: 'note warnbox' }, `⚠ ${text}`) : null;
}

/* ─────────────────────────── prévia (estilo chat) ─────────────────────────── */

function sampleVars(extra = {}) {
  const g = SRV.detail.guild;
  return {
    user: '\u0001@Viajante\u0002',
    membro: '\u0001@Viajante\u0002',
    'user.name': 'Viajante',
    nome: 'Viajante',
    'user.tag': 'viajante',
    'user.id': '123456789012345678',
    'user.avatar': '',
    server: g.name,
    servidor: g.name,
    'server.id': g.id,
    members: g.members,
    membros: g.members,
    level: 5,
    nivel: 5,
    action: 'aviso',
    acao: 'aviso',
    reason: 'spam no chat',
    motivo: 'spam no chat',
    ...extra
  };
}
function fill(text, vars = sampleVars()) {
  return String(text || '').replace(/\{([a-z.]+)\}/gi, (m, k) => (vars[k.toLowerCase()] ?? m));
}
/** markdown mínimo do Discord: **negrito**, *itálico*, __sublinhado__, `código`, menções */
function md(text) {
  let h = esc(text);
  h = h.replace(/`([^`]+)`/g, '<code>$1</code>');
  h = h.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  h = h.replace(/__([^_]+)__/g, '<u>$1</u>');
  h = h.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>');
  // eslint-disable-next-line no-control-regex -- \x01/\x02 marcam menções da prévia (nunca vêm do usuário)
  h = h.replace(/\u0001([^\u0002]*)\u0002/g, '<span class="mention">$1</span>');
  h = h.replace(/&lt;@&amp;?(\d+)&gt;/g, '<span class="mention">@cargo</span>');
  h = h.replace(/&lt;#(\d+)&gt;/g, (m, id) => `<span class="mention">#${esc(chName(id) || 'canal')}</span>`);
  return h.replace(/\n/g, '<br>');
}

/**
 * @param {{content?: string, embed?: {title?, description?, color?, image?, thumb?: boolean, footer?}}} msg
 */
function previewHtml(msg) {
  const d = SRV.detail;
  const e = msg.embed;
  const emb = e
    ? `<div class="dc-embed" style="--emb:${esc(e.color || '#e7644d')}">
        <div class="dc-emb-main">
          ${e.title ? `<div class="dc-emb-title">${md(e.title)}</div>` : ''}
          ${e.description ? `<div class="dc-emb-desc">${md(e.description)}</div>` : ''}
          ${e.image ? `<img class="dc-emb-img" src="${esc(e.image)}" alt="" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'dc-emb-img broken',textContent:'imagem não carregou'}))">` : ''}
          ${e.footer ? `<div class="dc-emb-foot">${esc(e.footer)}</div>` : ''}
        </div>
        ${e.thumb ? '<div class="dc-emb-thumb"></div>' : ''}
      </div>`
    : '';
  return `<div class="dc-msg">
      <img class="dc-ava" src="${esc(d.bot.avatar)}" alt="">
      <div class="dc-body">
        <div class="dc-head"><b>${esc(state.bots.get('morgana')?.name || 'Hornet')}</b><span class="dc-tag">BOT</span><span class="dc-time">hoje às ${new Date().toTimeString().slice(0, 5)}</span></div>
        ${msg.content ? `<div class="dc-text">${md(msg.content)}</div>` : ''}
        ${emb}
      </div>
    </div>`;
}

let previewTarget = null; // { box, build: () => msg }
function previewBox(build) {
  const box = el('div', { class: 'dc-preview', 'aria-label': 'Prévia' });
  previewTarget = { box, build };
  box.innerHTML = previewHtml(build()); // ainda fora da página: desenha direto
  return el('div', { class: 'preview-wrap' }, el('div', { class: 'preview-label' }, 'prévia'), box);
}
function renderPreview() {
  if (!previewTarget || !previewTarget.box.isConnected) return;
  previewTarget.box.innerHTML = previewHtml(previewTarget.build());
}

function testButton(kind, label = 'Enviar teste') {
  const msg = el('span', { class: 'save-msg' });
  const b = el('button', {
    type: 'button',
    class: 'btn small',
    onclick: async () => {
      if (isDirty() && !confirm('Há alterações não salvas — o teste usa o que está SALVO. Testar mesmo assim?')) return;
      b.disabled = true;
      msg.textContent = 'enviando…';
      msg.className = 'save-msg';
      try {
        const r = await api(`/api/hornet/guilds/${SRV.gid}/test`, { kind });
        msg.textContent = `✓ ${r.message}`;
        msg.className = 'save-msg ok';
      } catch (err) {
        msg.textContent = `✗ ${err.message}`;
        msg.className = 'save-msg bad';
      } finally {
        b.disabled = false;
      }
    }
  }, label);
  return el('div', { class: 'inline' }, b, msg);
}

/* ─────────────────────────── seções ─────────────────────────── */

const RENDER = {
  geral() {
    const d = SRV.detail;
    const s = SRV.draft;
    const p = d.bot.perms;
    const perm = (ok, text) => el('li', { class: ok ? 'ok' : 'no' }, `${ok ? '✓' : '✗'} ${text}`);
    const on = (b) => (b ? 'ligado' : 'desligado');
    const summary = [
      ['Boas-vindas', s.welcomeEnabled ? (s.welcome.custom ? 'mensagem própria' : 'padrão da Hornet') : 'desligado', 'boasvindas'],
      ['Saída', s.goodbyeEnabled ? (s.goodbye.custom ? 'mensagem própria' : 'padrão da Hornet') : 'desligado', 'saida'],
      ['Cargos automáticos', s.autoRoleIds.length ? `${s.autoRoleIds.length} cargo(s)` : 'nenhum', 'cargos'],
      ['Níveis', s.xp.enabled ? `${s.xp.rewards.length} recompensa(s)` : 'desligado', 'niveis'],
      ['Comandos desligados', String(s.commands.disabled.length), 'comandos'],
      ['Comandos próprios', String(s.commands.custom.length), 'personalizados'],
      ['Moderação automática', on(s.automod.enabled), 'automod'],
      ['Registro de eventos', s.logs.channelId ? `#${chName(s.logs.channelId) || '?'}` : 'sem canal', 'logs']
    ];
    return [
      el('div', { class: 'srv-hero' },
        d.guild.icon ? el('img', { src: d.guild.icon, alt: '' }) : el('span', { class: 'srv-ico big' }, d.guild.name.slice(0, 1)),
        el('div', {}, el('h2', {}, d.guild.name), el('p', { class: 'sub' }, `${d.guild.members} membros · prefixo ${d.prefix} · ${d.channels.length} canais · ${d.roles.length} cargos`))),
      group('Resumo', el('div', { class: 'srv-summary' }, ...summary.map(([k, v, sec]) => el('button', { type: 'button', class: 'sum-item', onclick: () => goSection(sec) }, el('span', {}, k), el('b', {}, v))))),
      group('Permissões da Hornet neste servidor',
        el('ul', { class: 'perm-list' },
          perm(p.admin || p.manageRoles, 'Gerenciar cargos (cargos automáticos e de nível)'),
          perm(p.admin || p.manageMessages, 'Gerenciar mensagens (moderação automática)'),
          perm(p.admin || p.moderate, 'Castigar membros (timeout automático)'),
          perm(p.admin || p.viewAudit, 'Ver registro de auditoria (motivo dos bans no registro)')),
        note('Se faltar alguma, ajuste no cargo da Hornet em <b>Configurações do servidor → Cargos</b>. Os cargos que ela dá precisam ficar <b>abaixo</b> do cargo dela.'))
    ];
  },

  boasvindas() {
    const custom = () => !!val('welcome.custom');
    const area = el('div', { class: 'stack' });
    const build = () => {
      area.innerHTML = '';
      if (!custom()) {
        area.append(note('A Hornet manda o cartão padrão dela: menção, embed com avatar, contagem de membros, data da conta e um GIF aleatório do tema.'));
        return;
      }
      area.append(
        txt('welcome.content', 'Texto fora do embed', { max: 1000, vars: VARS.member, placeholder: '{user}', help: 'Bom pra marcar a pessoa — menção dentro do embed não notifica.', onInput: renderPreview }),
        txt('welcome.title', 'Título', { max: 256, vars: VARS.member, onInput: renderPreview }),
        txt('welcome.description', 'Mensagem', { max: 4000, area: true, rows: 5, vars: VARS.member, onInput: renderPreview }),
        el('div', { class: 'two' }, colorInput('welcome.color', 'Cor da barra'), txt('welcome.image', 'Imagem ou GIF (link)', { max: 500, placeholder: 'https://…', onInput: renderPreview })),
        sw('welcome.showAvatar', 'Mostrar o avatar da pessoa', null, renderPreview)
      );
    };
    build();
    return [
      group('Boas-vindas',
        sw('welcomeEnabled', 'Mandar mensagem quando alguém entra'),
        chSel('welcomeChannelId', 'Canal', { env: 'welcome', off: true }),
        selectField('welcome.custom', 'Mensagem', [['false', 'Padrão da Hornet'], ['true', 'Minha mensagem']], {
          onChange: (v) => {
            put('welcome.custom', v === 'true');
            build();
            renderPreview();
          }
        })),
      el('div', { class: 'split' },
        el('div', {}, area),
        previewBox(() =>
          custom()
            ? { content: fill(val('welcome.content')), embed: (val('welcome.title') || val('welcome.description') || val('welcome.image')) ? { title: fill(val('welcome.title')), description: fill(val('welcome.description')), color: val('welcome.color'), image: fill(val('welcome.image')), thumb: val('welcome.showAvatar'), footer: '✦ Hallownest Bots · boas-vindas' } : null }
            : { content: `✨ ${fill('{user}')} chegou em **${SRV.detail.guild.name}**!`, embed: { title: '🌿 Bem-vindo(a) ao hall!', description: `Olá, ${fill('{user}')}! 🍃\n\nFique à vontade, leia as regras e aproveite o hall.`, color: '#e7644d', thumb: true, footer: '✦ Hallownest Bots · boas-vindas' } }
        )),
      testButton('welcome', 'Enviar teste no canal'),
      group('Mensagem no privado (DM)',
        sw('welcome.dmEnabled', 'Mandar também uma DM pra quem entra'),
        txt('welcome.dmText', 'Texto da DM', { max: 2000, area: true, vars: VARS.member }),
        note('Quem tem DMs fechadas simplesmente não recebe.'))
    ];
  },

  saida() {
    const custom = () => !!val('goodbye.custom');
    const area = el('div', { class: 'stack' });
    const build = () => {
      area.innerHTML = '';
      if (!custom()) {
        area.append(note('A Hornet manda o cartão padrão de despedida (avatar, há quanto tempo estava, membros restantes e um GIF).'));
        return;
      }
      area.append(
        txt('goodbye.content', 'Texto fora do embed', { max: 1000, vars: VARS.member, onInput: renderPreview }),
        txt('goodbye.title', 'Título', { max: 256, vars: VARS.member, onInput: renderPreview }),
        txt('goodbye.description', 'Mensagem', { max: 4000, area: true, rows: 5, vars: VARS.member, onInput: renderPreview }),
        el('div', { class: 'two' }, colorInput('goodbye.color', 'Cor da barra'), txt('goodbye.image', 'Imagem ou GIF (link)', { max: 500, placeholder: 'https://…', onInput: renderPreview })),
        sw('goodbye.showAvatar', 'Mostrar o avatar da pessoa', null, renderPreview)
      );
    };
    build();
    return [
      group('Saída',
        sw('goodbyeEnabled', 'Mandar mensagem quando alguém sai'),
        chSel('goodbyeChannelId', 'Canal', { env: 'goodbye', off: true }),
        selectField('goodbye.custom', 'Mensagem', [['false', 'Padrão da Hornet'], ['true', 'Minha mensagem']], {
          onChange: (v) => {
            put('goodbye.custom', v === 'true');
            build();
            renderPreview();
          }
        })),
      el('div', { class: 'split' },
        el('div', {}, area),
        previewBox(() =>
          custom()
            ? { content: fill(val('goodbye.content')), embed: (val('goodbye.title') || val('goodbye.description') || val('goodbye.image')) ? { title: fill(val('goodbye.title')), description: fill(val('goodbye.description')), color: val('goodbye.color'), image: fill(val('goodbye.image')), thumb: val('goodbye.showAvatar'), footer: '✦ Hallownest Bots · despedida' } : null }
            : { content: `💨 ${fill('{user}')} partiu...`, embed: { title: '🍂 Até logo!', description: `**viajante** saiu de **${SRV.detail.guild.name}**.\n\nAs portas do hall ficam abertas se quiser voltar. 🕯️`, color: '#95a5a6', thumb: true, footer: '✦ Hallownest Bots · despedida' } }
        )),
      testButton('goodbye', 'Enviar teste no canal')
    ];
  },

  cargos() {
    const p = SRV.detail.bot.perms;
    return [
      group('Cargos automáticos',
        warnIf(!p.admin && !p.manageRoles, 'A Hornet não tem a permissão "Gerenciar cargos" — ela não vai conseguir dar cargos.'),
        multi('autoRoleIds', 'Cargos dados a quem entra', 'role', { max: 10, assignableOnly: true, help: 'Até 10. Cargos acima do cargo da Hornet não aparecem como opção.' }),
        note('Dica: se o servidor usa verificação por regras (onboarding do Discord), o cargo entra assim que a pessoa aceita.'))
    ];
  },

  niveis() {
    const p = SRV.detail.bot.perms;
    const chanRow = el('div');
    const drawChan = () => {
      chanRow.innerHTML = '';
      if (val('xp.levelUpMode') === 'channel') chanRow.append(chSel('xp.levelUpChannelId', 'Canal dos avisos de nível', { none: '— escolher —' }));
    };
    drawChan();

    const rewards = el('div', { class: 'rewards' });
    const drawRewards = () => {
      rewards.innerHTML = '';
      const list = val('xp.rewards') || [];
      list.forEach((r, i) => {
        const lv = el('input', { type: 'number', min: 1, max: 1000, value: r.level, 'aria-label': 'nível' });
        lv.oninput = () => {
          list[i].level = Math.max(1, Math.min(1000, Math.round(Number(lv.value)) || 1));
          put('xp.rewards', list);
        };
        rewards.append(el('div', { class: 'reward' },
          el('span', { class: 'muted' }, 'nível'), lv, el('span', { class: 'muted' }, '→'),
          roleSel(r.roleId, (id) => {
            list[i].roleId = id;
            put('xp.rewards', list);
          }),
          el('button', { type: 'button', class: 'btn small ghost', 'aria-label': 'remover', onclick: () => { list.splice(i, 1); put('xp.rewards', list); drawRewards(); } }, '✕')));
      });
      if (list.length < 50) {
        rewards.append(el('button', {
          type: 'button',
          class: 'btn small ghost',
          onclick: () => {
            const last = list[list.length - 1]?.level || 0;
            put('xp.rewards', [...list, { level: last + 5, roleId: null }]);
            drawRewards();
          }
        }, '+ recompensa'));
      }
    };
    drawRewards();

    return [
      group('XP por mensagem',
        sw('xp.enabled', 'Ganhar XP conversando'),
        el('div', { class: 'three' },
          num('xp.min', 'XP mínimo', { min: 0, max: 500 }),
          num('xp.max', 'XP máximo', { min: 0, max: 500 }),
          num('xp.cooldownSec', 'Espera entre ganhos', { min: 0, max: 3600, suffix: 's' })),
        note('Cada mensagem (fora de comandos) dá um valor aleatório entre o mínimo e o máximo, no máximo uma vez a cada "espera". Pro nível N são precisos 100 + 50×(N−1) XP.'),
        multi('xp.noXpChannels', 'Canais que não dão XP', 'channel', { help: 'Threads seguem a regra do canal de onde saem.', types: ['text', 'announce', 'forum'] }),
        multi('xp.noXpRoles', 'Cargos que não ganham XP', 'role', { assignableOnly: false })),
      group('Aviso de nível',
        selectField('xp.levelUpMode', 'Onde avisar', [['same', 'No canal da conversa'], ['channel', 'Num canal fixo'], ['dm', 'No privado (DM)'], ['off', 'Não avisar']], { onChange: drawChan }),
        chanRow,
        txt('xp.levelUpMessage', 'Mensagem', { max: 1000, area: true, rows: 3, vars: VARS.level, placeholder: 'vazio = cartão padrão da Hornet com uma citação de Hallownest', onInput: renderPreview }),
        previewBox(() =>
          val('xp.levelUpMessage')?.trim()
            ? { content: fill(val('xp.levelUpMessage')) }
            : { embed: { title: '🌟 Level up!', description: `${fill('{user}')} alcançou o **nível 5**!\n*“Hallownest espera.”* — Quirrel`, color: '#f1c40f', thumb: true } }
        )),
      group('Cargos por nível',
        warnIf(!p.admin && !p.manageRoles, 'A Hornet não tem a permissão "Gerenciar cargos".'),
        rewards,
        sw('xp.removeOldRewards', 'Ficar só com o cargo do nível mais alto', 'Desligado: a pessoa acumula todos os cargos que já ganhou.'),
        note('Vale a partir do próximo nível que a pessoa subir.'))
    ];
  },

  comandos() {
    const d = SRV.detail;
    const disabled = new Set(val('commands.disabled'));
    const byCat = new Map();
    for (const c of d.commands) {
      if (d.locked.includes(c.name)) continue;
      if (!byCat.has(c.category)) byCat.set(c.category, []);
      byCat.get(c.category).push(c);
    }
    const save = () => put('commands.disabled', [...disabled].sort());
    const cats = [...byCat.entries()].sort((a, b) => (CATEGORY[a[0]] || a[0]).localeCompare(CATEGORY[b[0]] || b[0]));
    const filter = el('input', { type: 'search', placeholder: 'procurar comando…', class: 'cmd-filter' });
    const list = el('div', { class: 'cmd-cats' });
    const draw = () => {
      list.innerHTML = '';
      const q = filter.value.trim().toLowerCase().replace(/^!/, '');
      for (const [cat, cmds] of cats) {
        const shown = cmds.filter((c) => !q || c.name.includes(q) || c.aliases.some((a) => a.includes(q)) || c.description.toLowerCase().includes(q));
        if (!shown.length) continue;
        const allOn = shown.every((c) => !disabled.has(c.name));
        list.append(el('div', { class: 'cmd-cat' },
          el('div', { class: 'cmd-cat-head' },
            el('h4', {}, CATEGORY[cat] || cat),
            el('button', { type: 'button', class: 'btn small ghost', onclick: () => { for (const c of shown) allOn ? disabled.add(c.name) : disabled.delete(c.name); save(); draw(); } }, allOn ? 'desligar todos' : 'ligar todos')),
          ...shown.map((c) => {
            const input = el('input', { type: 'checkbox' });
            input.checked = !disabled.has(c.name);
            input.onchange = () => {
              input.checked ? disabled.delete(c.name) : disabled.add(c.name);
              save();
              row.classList.toggle('off', !input.checked);
            };
            const row = el('label', { class: `cmd-row${input.checked ? '' : ' off'}` },
              input, el('span', { class: 'track' }, el('i')),
              el('span', { class: 'cmd-name' }, `${d.prefix}${c.name}`),
              el('span', { class: 'cmd-desc' }, c.description),
              c.aliases.length ? el('span', { class: 'cmd-alias', title: c.aliases.map((a) => d.prefix + a).join(' ') }, `+${c.aliases.length} apelido${c.aliases.length > 1 ? 's' : ''}`) : null);
            return row;
          })));
      }
      if (!list.childElementCount) list.append(note('Nenhum comando com esse nome.'));
    };
    filter.oninput = draw;
    draw();
    return [
      group('Onde a Hornet escuta',
        multi('commands.ignoredChannels', 'Canais onde os comandos são ignorados', 'channel', { types: ['text', 'announce', 'forum'], help: 'Quem tem "Gerenciar servidor" continua podendo usar comandos nesses canais.' })),
      group('Comandos ligados',
        note(`Desligar um comando desliga todos os apelidos dele (e o /slash). <code>${d.prefix}config</code> nunca desliga.`),
        filter,
        list)
    ];
  },

  personalizados() {
    const d = SRV.detail;
    const wrap = el('div', { class: 'ccmds' });
    const draw = () => {
      wrap.innerHTML = '';
      const list = val('commands.custom') || [];
      if (!list.length) wrap.append(note('Nenhum comando ainda. Exemplos: <code>!regras</code>, <code>!ip</code>, <code>!redes</code>.'));
      list.forEach((c, i) => {
        const upd = (k, v) => {
          list[i][k] = v;
          put('commands.custom', list);
        };
        const name = el('input', { maxlength: 32, placeholder: 'nome', value: c.name, class: 'mono' });
        name.oninput = () => upd('name', name.value.trim().toLowerCase().replace(/^!/, ''));
        const aliases = el('input', { maxlength: 200, placeholder: 'apelidos (separados por vírgula)', value: (c.aliases || []).join(', ') });
        aliases.oninput = () => upd('aliases', aliases.value.split(',').map((x) => x.trim().toLowerCase().replace(/^!/, '')).filter(Boolean));
        const resp = el('textarea', { rows: 3, maxlength: 2000, placeholder: 'resposta' });
        resp.value = c.response || '';
        const prev = el('div', { class: 'dc-preview small' });
        const drawPrev = () => {
          prev.innerHTML = previewHtml(list[i].embed ? { embed: { title: fill(list[i].title), description: fill(list[i].response), color: list[i].color || '#e7644d' } } : { content: fill(list[i].response) });
        };
        resp.oninput = () => {
          upd('response', resp.value);
          drawPrev();
        };
        const embedOpts = el('div', { class: 'two' });
        const drawEmbed = () => {
          embedOpts.innerHTML = '';
          if (!list[i].embed) return;
          const title = el('input', { maxlength: 256, placeholder: 'título (opcional)', value: list[i].title || '' });
          title.oninput = () => { upd('title', title.value); drawPrev(); };
          const color = el('input', { type: 'color', class: 'color', value: list[i].color || '#e7644d' });
          color.oninput = () => { upd('color', color.value); drawPrev(); };
          embedOpts.append(field('Título', title), field('Cor', color));
        };
        const mk = (k, label, onChange) => {
          const input = el('input', { type: 'checkbox' });
          input.checked = !!list[i][k];
          input.onchange = () => {
            upd(k, input.checked);
            onChange?.();
          };
          return el('label', { class: 'switch' }, input, el('span', { class: 'track' }, el('i')), el('span', {}, label));
        };
        drawEmbed();
        drawPrev();
        wrap.append(el('div', { class: 'ccmd card' },
          el('div', { class: 'ccmd-head' },
            el('span', { class: 'pfx' }, d.prefix), name, aliases,
            el('button', { type: 'button', class: 'btn small danger', onclick: () => { if (confirm(`Apagar ${d.prefix}${c.name || 'comando'}?`)) { list.splice(i, 1); put('commands.custom', list); draw(); } } }, 'apagar')),
          resp,
          el('div', { class: 'varchips' }, el('span', { class: 'muted' }, 'inserir:'), ...VARS.cmd.map((v) => el('button', { type: 'button', class: 'vchip', onclick: () => insertAtCursor(resp, v) }, v))),
          el('div', { class: 'inline' }, mk('embed', 'Em caixa (embed)', () => { drawEmbed(); drawPrev(); }), mk('deleteTrigger', 'Apagar a mensagem de quem chamou')),
          embedOpts,
          prev));
      });
      if (list.length < 100) {
        wrap.append(el('button', {
          type: 'button',
          class: 'btn',
          onclick: () => {
            put('commands.custom', [...list, { name: '', aliases: [], response: '', embed: false, title: '', color: '', deleteTrigger: false }]);
            draw();
            wrap.querySelector('.ccmd:last-of-type input')?.focus();
          }
        }, '+ novo comando'));
      }
    };
    draw();
    return [
      group('Comandos próprios',
        note('Respostas fixas pra perguntas comuns. Não podem ter o mesmo nome de um comando da Hornet. Menções a @everyone e cargos nunca disparam.'),
        wrap)
    ];
  },

  automod() {
    const p = SRV.detail.bot.perms;
    return [
      group('Moderação automática',
        sw('automod.enabled', 'Ligar a moderação automática'),
        warnIf(!p.admin && !p.manageMessages, 'A Hornet não tem "Gerenciar mensagens" — não consegue apagar nada.'),
        note('Quem tem "Gerenciar mensagens" nunca é afetado.')),
      group('O que bloquear',
        sw('automod.invites', 'Convites de outros servidores (discord.gg/…)'),
        sw('automod.links', 'Links (exceto os sites permitidos abaixo)'),
        wordsArea('automod.allowedDomains', 'Sites permitidos', { placeholder: 'youtube.com\ntwitch.tv', help: 'Um por linha. Subdomínios valem (www.youtube.com, m.youtube.com…).' }),
        num('automod.maxMentions', 'Máximo de menções numa mensagem', { min: 0, max: 50, help: '0 = sem limite.' }),
        wordsArea('automod.badWords', 'Palavras proibidas', { placeholder: 'uma por linha', help: 'Palavra inteira, sem ligar pra maiúsculas ou acentos. Frases com espaço também valem.' })),
      group('Exceções',
        multi('automod.exemptRoles', 'Cargos liberados', 'role', { assignableOnly: false }),
        multi('automod.exemptChannels', 'Canais liberados', 'channel', { types: ['text', 'announce', 'forum'] })),
      group('O que fazer',
        sw('automod.warnUser', 'Avisar a pessoa no canal (a mensagem some em 8s)'),
        num('automod.timeoutMin', 'Castigo (timeout)', { min: 0, max: 1440, suffix: 'min', help: '0 = só apaga.' }),
        warnIf(val('automod.timeoutMin') > 0 && !p.admin && !p.moderate, 'A Hornet não tem "Castigar membros".'),
        note('Cada remoção também aparece no canal de <b>Registro de eventos</b>, se houver.'))
    ];
  },

  logs() {
    const p = SRV.detail.bot.perms;
    return [
      group('Registro de eventos',
        chSel('logs.channelId', 'Canal do registro', { none: '— desligado —' }),
        note('Dica: um canal só da staff. Mensagens apagadas/editadas NESTE canal não são registradas (evita loop).'),
        testButton('logs', 'Mandar mensagem de teste')),
      group('O que registrar',
        el('div', { class: 'two' },
          sw('logs.messageDelete', 'Mensagens apagadas'),
          sw('logs.messageEdit', 'Mensagens editadas'),
          sw('logs.memberJoin', 'Entradas'),
          sw('logs.memberLeave', 'Saídas'),
          sw('logs.bans', 'Banimentos'),
          sw('logs.nicknames', 'Mudança de apelido'),
          sw('logs.roles', 'Cargos ganhos/perdidos'),
          sw('logs.voice', 'Entrar/sair de canais de voz')),
        warnIf(val('logs.bans') && !p.admin && !p.viewAudit, 'Sem "Ver registro de auditoria" o motivo dos bans feitos fora da Hornet não aparece.'),
        note('Mensagens enviadas antes da Hornet ligar não têm o conteúdo guardado — aparecem como "mensagem antiga".'))
    ];
  },

  punicoes() {
    return [
      group('Registro da moderação',
        chSel('logChannelId', 'Canal dos !ban, !kick, !timeout, !warn', { none: '— nenhum —' }),
        note('Cada punição feita pelos comandos da Hornet vira uma linha nesse canal (e fica no <code>!modlogs</code>).')),
      group('Aviso pra quem foi punido',
        sw('punish.dm', 'Mandar DM pra pessoa punida'),
        txt('punish.dmText', 'Mensagem', { max: 1500, area: true, rows: 3, vars: VARS.punish, onInput: renderPreview }),
        previewBox(() => ({ content: fill(val('punish.dmText')) })),
        note('No ban e no kick a DM é mandada ANTES — depois a Hornet já não alcança a pessoa.'))
    ];
  },

  live() {
    const statusBox = el('p', { class: 'note' }, 'verificando a live…');
    api('/api/live')
      .then((s) => {
        statusBox.innerHTML = s.error
          ? `⚠ O painel não consegue ver a live: ${esc(s.error)}`
          : s.live
            ? `🔴 <b>Ao vivo agora</b> em twitch.tv/${esc(s.channel)} — ${esc(s.game || '')}`
            : `⚫ Offline (twitch.tv/${esc(s.channel || '?')}) · checado ${s.checkedAt ? `às ${new Date(s.checkedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : '—'}`;
      })
      .catch(() => (statusBox.textContent = ''));
    const roleBox = field('Cargo pra marcar', roleSel(val('liveAnnounce.roleId'), (id) => { put('liveAnnounce.roleId', id); renderPreview(); }, { assignableOnly: false, none: '— ninguém —' }), 'Ex.: um cargo "Avisos de live" que a pessoa pega em Cargos por reação.');
    return [
      group('Aviso de live',
        sw('liveAnnounce.enabled', 'Avisar aqui quando a live começar'),
        chSel('liveAnnounce.channelId', 'Canal do aviso', { none: '— escolher —' }),
        roleBox,
        txt('liveAnnounce.message', 'Mensagem', { max: 1500, area: true, rows: 3, vars: ['{role}', '{canal}', '{titulo}', '{jogo}', '{link}'], onInput: renderPreview }),
        previewBox(() => {
          const r = roleOf(val('liveAnnounce.roleId'));
          const vars = sampleVars({ role: r ? `\u0001@${r.name}\u0002` : '', cargo: r ? `\u0001@${r.name}\u0002` : '', canal: 'SrViego', channel: 'SrViego', titulo: 'Zerando o Hollow Knight sem morrer', title: 'Zerando o Hollow Knight sem morrer', jogo: 'Hollow Knight', game: 'Hollow Knight', link: 'https://twitch.tv/srviego', url: 'https://twitch.tv/srviego' });
          return { content: fill(val('liveAnnounce.message'), vars), embed: { title: 'Zerando o Hollow Knight sem morrer', description: '**Jogando**\nHollow Knight', color: '#9146ff', footer: 'Hallownest · live' } };
        }),
        testButton('live', 'Enviar aviso de teste'),
        note('Quem percebe a live é o <b>painel</b> (olha a Twitch a cada minuto, com o canal e o token do Knight). Funciona mesmo com o Knight desligado — só a Hornet precisa estar desperta.'),
        statusBox)
    ];
  },

  reacao() {
    const d = SRV.detail;
    const box = el('div', { class: 'stack' });
    const blank = () => ({ id: null, channelId: null, title: 'Escolha seus cargos', text: '', color: '#e7644d', pairs: [{ emoji: '', roleId: null }] });
    let ed = null; // painel sendo editado
    const msg = el('span', { class: 'save-msg' });

    const emojiInput = (pair, onChange) => {
      const inp = el('input', { class: 'emoji-in', maxlength: 40, placeholder: '🎮', value: pair.label || pair.emoji || '' });
      inp.oninput = () => onChange(inp.value.trim());
      const pick = d.emojis.length
        ? el('select', { class: 'emoji-pick', title: 'emojis do servidor' }, el('option', { value: '' }, '☺'), ...d.emojis.map((e) => el('option', { value: `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` }, `:${e.name}:`)))
        : null;
      if (pick) pick.onchange = () => { if (pick.value) { inp.value = pick.value; onChange(pick.value); } pick.value = ''; };
      return el('span', { class: 'inline' }, inp, pick);
    };

    const draw = () => {
      box.innerHTML = '';
      const list = d.reactionRoles || [];
      if (!ed) {
        if (!list.length) box.append(note('Nenhuma mensagem de cargos ainda. Crie uma: a Hornet posta no canal, reage com os emojis, e quem reagir ganha o cargo (tirar a reação tira o cargo).'));
        for (const p of list) {
          box.append(el('div', { class: 'card rr-card' },
            el('div', { class: 'rr-head' }, el('b', {}, p.title || '(sem título)'), el('span', { class: 'muted' }, `#${chName(p.channelId) || '?'}`)),
            el('div', { class: 'rr-pairs' }, ...p.pairs.map((x) => el('span', { class: 'rchip', style: roleOf(x.roleId)?.color ? `--chip:${roleOf(x.roleId).color}` : null }, `${/^\d+$/.test(x.emoji) ? ':' + (d.emojis.find((e) => e.id === x.emoji)?.name || 'emoji') + ':' : x.label || x.emoji}  @${roleOf(x.roleId)?.name || '?'}`))),
            el('div', { class: 'inline' },
              el('button', { type: 'button', class: 'btn small', onclick: () => { ed = clone(p); ed.pairs = ed.pairs.map((x) => ({ emoji: x.label || x.emoji, roleId: x.roleId })); draw(); } }, 'editar'),
              el('button', { type: 'button', class: 'btn small danger', onclick: async () => {
                if (!confirm('Apagar esta mensagem de cargos? (a mensagem some do Discord; os cargos já dados ficam)')) return;
                try { const r = await api(`/api/hornet/guilds/${SRV.gid}/reaction-roles`, { action: 'delete', id: p.id }); d.reactionRoles = r.reactionRoles; draw(); } catch (err) { alert(err.message); }
              } }, 'apagar'))));
        }
        box.append(el('button', { type: 'button', class: 'btn', onclick: () => { ed = blank(); draw(); } }, '+ nova mensagem de cargos'));
        return;
      }
      // editor
      const ch = el('select', {}, el('option', { value: '' }, '— escolher canal —'), ...channelOptions(['text', 'announce']));
      ch.value = ed.channelId || '';
      ch.onchange = () => (ed.channelId = ch.value || null);
      const title = el('input', { maxlength: 256, value: ed.title });
      title.oninput = () => (ed.title = title.value);
      const text = el('textarea', { rows: 3, maxlength: 2000, placeholder: 'texto acima da lista (opcional)' });
      text.value = ed.text;
      text.oninput = () => (ed.text = text.value);
      const color = el('input', { type: 'color', class: 'color', value: ed.color || '#e7644d' });
      color.oninput = () => (ed.color = color.value);
      const rows = el('div', { class: 'rewards' });
      const drawRows = () => {
        rows.innerHTML = '';
        ed.pairs.forEach((pair, i) => {
          rows.append(el('div', { class: 'reward rr-row' },
            emojiInput(pair, (v) => (pair.emoji = v)),
            el('span', { class: 'muted' }, '→'),
            roleSel(pair.roleId, (id) => (pair.roleId = id)),
            el('button', { type: 'button', class: 'btn small ghost', 'aria-label': 'remover', onclick: () => { ed.pairs.splice(i, 1); drawRows(); } }, '✕')));
        });
        if (ed.pairs.length < 20) rows.append(el('button', { type: 'button', class: 'btn small ghost', onclick: () => { ed.pairs.push({ emoji: '', roleId: null }); drawRows(); } }, '+ par emoji → cargo'));
      };
      drawRows();
      const publish = el('button', { type: 'button', class: 'btn primary', onclick: async () => {
        publish.disabled = true;
        msg.textContent = 'publicando…';
        msg.className = 'save-msg';
        try {
          const r = await api(`/api/hornet/guilds/${SRV.gid}/reaction-roles`, { action: 'publish', panel: ed });
          d.reactionRoles = r.reactionRoles;
          ed = null;
          draw();
          msg.textContent = '✓ publicado no Discord';
          msg.className = 'save-msg ok';
        } catch (err) {
          msg.textContent = `✗ ${err.message}`;
          msg.className = 'save-msg bad';
          publish.disabled = false;
        }
      } }, ed.id ? 'Atualizar no Discord' : 'Publicar no Discord');
      box.append(el('div', { class: 'card stack' },
        field('Canal', ch),
        el('div', { class: 'two' }, field('Título', title), field('Cor', color)),
        field('Texto', text),
        field('Emojis e cargos', rows, 'Cole um emoji (🎮) ou escolha um do servidor no ☺. Só aparecem cargos abaixo do cargo da Hornet.'),
        el('div', { class: 'inline' }, publish, el('button', { type: 'button', class: 'btn ghost', onclick: () => { ed = null; draw(); } }, 'cancelar'), msg)));
    };
    draw();
    const p = d.bot.perms;
    return [
      group('Cargos por reação',
        warnIf(!p.admin && !p.manageRoles, 'A Hornet não tem "Gerenciar cargos" — não vai conseguir dar os cargos.'),
        box,
        note('Vale na hora — não precisa do botão Salvar lá embaixo.'))
    ];
  },

  sorteios() {
    const d = SRV.detail;
    const list = el('div', { class: 'gw-list' });
    const msg = el('span', { class: 'save-msg' });
    const fmt = (ms) => {
      const m = Math.max(0, Math.round(ms / 6e4));
      return m < 60 ? `${m} min` : m < 2880 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}min` : ''}` : `${Math.round(m / 1440)} dias`;
    };
    const act = async (body) => {
      msg.textContent = '…';
      msg.className = 'save-msg';
      try {
        const r = await api(`/api/hornet/guilds/${SRV.gid}/giveaways`, body);
        d.giveaways = r.giveaways;
        draw();
        msg.textContent = body.action === 'create' ? '✓ sorteio criado no Discord' : `✓ pronto — ${r.result?.winners?.length || 0} vencedor(es) entre ${r.result?.participants ?? 0} participante(s)`;
        msg.className = 'save-msg ok';
      } catch (err) {
        msg.textContent = `✗ ${err.message}`;
        msg.className = 'save-msg bad';
      }
    };
    const draw = () => {
      list.innerHTML = '';
      if (!d.giveaways?.length) list.append(note('Nenhum sorteio ainda.'));
      for (const g of d.giveaways || []) {
        list.append(el('div', { class: `gw-row${g.ended ? ' ended' : ''}` },
          el('span', { class: 'mono gw-id' }, g.id),
          el('b', {}, g.prize),
          el('span', { class: 'muted' }, g.ended ? (g.winnerIds.length ? `${g.winnerIds.length} vencedor(es)` : 'sem participantes') : `termina em ${fmt(g.endsAt - Date.now())} · ${g.winners} vencedor(es)`),
          el('span', { class: 'muted' }, `#${chName(g.channelId) || '?'}`),
          g.ended
            ? el('button', { type: 'button', class: 'btn small ghost', onclick: () => confirm('Sortear de novo entre os mesmos participantes?') && act({ action: 'reroll', id: g.id }) }, 'sortear de novo')
            : el('button', { type: 'button', class: 'btn small', onclick: () => confirm('Encerrar agora e sortear?') && act({ action: 'end', id: g.id }) }, 'encerrar agora')));
      }
    };
    draw();
    const ch = el('select', {}, el('option', { value: '' }, '— canal —'), ...channelOptions(['text', 'announce']));
    const prize = el('input', { maxlength: 200, placeholder: 'ex.: Hollow Knight na Steam' });
    const dur = el('input', { maxlength: 12, value: '1d', class: 'mono', placeholder: '30m · 2h · 1d' });
    const win = el('input', { type: 'number', min: 1, max: 20, value: 1 });
    return [
      group('Novo sorteio',
        el('div', { class: 'two' }, field('Canal', ch), field('Prêmio', prize)),
        el('div', { class: 'two' }, field('Duração', dur, '30m · 2h · 1d · 1h30m (até 30 dias)'), field('Vencedores', win)),
        el('div', { class: 'inline' },
          el('button', { type: 'button', class: 'btn primary', onclick: () => act({ action: 'create', channelId: ch.value, prize: prize.value, duration: dur.value, winners: Number(win.value) }) }, 'Criar sorteio'),
          msg),
        note('A Hornet posta o sorteio com 🎉; quem reagir participa. No chat a staff também pode: <code>!sorteio 1h 2 prêmio</code> · <code>!sorteio lista</code> · <code>!sorteio fim id</code> · <code>!sorteio refazer id</code>.')),
      group('Sorteios', list)
    ];
  },

  extras() {
    return [
      group('Canais dos sistemas',
        el('div', { class: 'two' },
          chSel('pokemonChannelId', 'Pokémon', { env: 'pokemon', off: true }),
          chSel('bakeryChannelId', 'Padaria (avisos do forno)', { env: 'bakery', off: true }),
          chSel('rankingChannelId', 'Ranking semanal'))),
      group('Tickets',
        sw('ticketEnabled', 'Permitir abrir tickets (!ticket)'),
        el('div', { class: 'two' },
          chSel('ticketCategoryId', 'Categoria onde os tickets nascem', { types: ['category'], none: '— nenhuma —' }),
          field('Cargo da equipe de suporte', roleSel(val('ticketStaffRoleId'), (id) => put('ticketStaffRoleId', id), { assignableOnly: false, none: '— nenhum —' })))),
      group('Mural de estrelas',
        el('div', { class: 'three' },
          chSel('starboardChannelId', 'Canal do mural', { none: '— desligado —' }),
          txt('starboardEmoji', 'Emoji', { max: 64, placeholder: '⭐' }),
          num('starboardMin', 'Reações pra entrar', { min: 1, max: 50 })))
    ];
  }
};

/* ─────────────────────────── estado / salvar ─────────────────────────── */

function dirtyKeys() {
  if (!SRV.detail || !SRV.draft) return [];
  return Object.keys(SRV.draft).filter((k) => JSON.stringify(SRV.draft[k]) !== JSON.stringify(SRV.detail.settings[k]));
}
const isDirty = () => dirtyKeys().length > 0;

function updateSaveBar() {
  const bar = $('#srvSave');
  if (!bar) return;
  const n = dirtyKeys().length;
  bar.classList.toggle('dirty', n > 0);
  $('#srvSaveMsg').textContent = n ? `${n} parte${n > 1 ? 's' : ''} com alterações não salvas` : 'tudo salvo';
  $('#srvSaveMsg').className = 'save-msg';
  $('#srvSaveBtn').disabled = !n || SRV.busy;
  $('#srvUndoBtn').disabled = !n || SRV.busy;
}

async function saveServer() {
  const keys = dirtyKeys();
  if (!keys.length) return;
  const patch = {};
  for (const k of keys) patch[k] = SRV.draft[k];
  SRV.busy = true;
  updateSaveBar();
  $('#srvSaveMsg').textContent = 'salvando…';
  try {
    const r = await api(`/api/hornet/guilds/${SRV.gid}/settings`, { patch });
    SRV.detail.settings = r.settings;
    SRV.draft = clone(r.settings);
    SRV.busy = false;
    updateSaveBar();
    $('#srvSaveMsg').textContent = '✓ salvo — já vale no servidor';
    $('#srvSaveMsg').className = 'save-msg ok';
    renderSection(); // normaliza (ex.: nomes de comandos)
  } catch (err) {
    SRV.busy = false;
    updateSaveBar();
    $('#srvSaveMsg').textContent = `✗ ${err.message}`;
    $('#srvSaveMsg').className = 'save-msg bad';
  }
}

function undoServer() {
  SRV.draft = clone(SRV.detail.settings);
  renderSection();
  updateSaveBar();
}

function confirmLeave() {
  return !isDirty() || confirm('Há alterações não salvas neste servidor. Descartar?');
}

/* ─────────────────────────── render ─────────────────────────── */

function goSection(id) {
  SRV.section = id;
  localSet('painel.srv.sec', id);
  renderNav();
  renderSection();
  $('#srvBody').scrollTop = 0;
}

function renderNav() {
  const nav = $('#srvNav');
  nav.innerHTML = '';
  const dirty = new Set(dirtyKeys());
  const touches = {
    boasvindas: ['welcome', 'welcomeEnabled', 'welcomeChannelId'],
    saida: ['goodbye', 'goodbyeEnabled', 'goodbyeChannelId'],
    cargos: ['autoRoleIds'],
    niveis: ['xp'],
    comandos: ['commands'],
    personalizados: ['commands'],
    automod: ['automod'],
    logs: ['logs'],
    punicoes: ['punish', 'logChannelId'],
    live: ['liveAnnounce'],
    extras: ['pokemonChannelId', 'bakeryChannelId', 'rankingChannelId', 'ticketEnabled', 'ticketCategoryId', 'ticketStaffRoleId', 'starboardChannelId', 'starboardEmoji', 'starboardMin']
  };
  for (const [id, label] of SECTIONS) {
    const mark = (touches[id] || []).some((k) => dirty.has(k));
    nav.append(el('button', { type: 'button', class: 'srv-tab', 'aria-current': String(id === SRV.section), onclick: () => goSection(id) }, label, mark ? el('i', { class: 'dot', title: 'alterado' }) : null));
  }
}

function renderSection() {
  FORM = FORM_SRV;
  const body = $('#srvBody');
  previewTarget = null;
  body.innerHTML = '';
  if (!SRV.detail) return;
  const fn = RENDER[SRV.section] || RENDER.geral;
  body.append(...fn().filter(Boolean));
}

function renderPicker() {
  const box = $('#srvPicker');
  box.innerHTML = '';
  for (const g of SRV.guilds || []) {
    box.append(el('button', {
      type: 'button',
      class: 'srv-pick',
      'aria-current': String(g.id === SRV.gid),
      title: `${g.name} · ${g.members} membros`,
      onclick: () => {
        if (g.id === SRV.gid || !confirmLeave()) return;
        openGuild(g.id);
      }
    }, g.icon ? el('img', { src: g.icon, alt: '' }) : el('span', { class: 'srv-ico' }, g.name.slice(0, 1)), el('span', {}, g.name)));
  }
}

function renderState(html) {
  $('#srvShell').hidden = true;
  const s = $('#srvState');
  s.hidden = false;
  s.innerHTML = html;
}

async function openGuild(id) {
  SRV.gid = id;
  localSet('painel.srv.gid', id);
  renderPicker();
  $('#srvBody').innerHTML = '<p class="note">carregando…</p>';
  try {
    SRV.detail = await api(`/api/hornet/guilds/${id}`);
    SRV.draft = clone(SRV.detail.settings);
  } catch (err) {
    $('#srvBody').innerHTML = `<p class="note bad">✗ ${esc(err.message)}</p>`;
    return;
  }
  $('#srvState').hidden = true;
  $('#srvShell').hidden = false;
  renderNav();
  renderSection();
  updateSaveBar();
}

const OFFLINE_HINT = {
  notoken: 'O painel ainda não tem a senha da Hornet. Isso se resolve sozinho: <b>Renasça a Hornet</b> uma vez.',
  offline: 'A Hornet está dormindo — ou foi ligada antes desta função existir. <b>Desperte</b> (ou <b>Renasça</b>) a Hornet.',
  auth: 'A senha da conexão mudou. <b>Renasça a Hornet</b>.',
  timeout: 'A Hornet não respondeu. Ela pode estar travada — veja os Ecos.'
};

async function loadServers() {
  const b = state.bots.get('morgana');
  renderState('<p class="note">falando com a Hornet…</p>');
  try {
    SRV.status = await api('/api/hornet/status');
  } catch (err) {
    const code = /dormindo|offline/i.test(err.message) ? 'offline' : /senha mudou/i.test(err.message) ? 'auth' : /ainda não tem a senha/i.test(err.message) ? 'notoken' : 'timeout';
    const running = b?.status === 'running';
    renderState(`<div class="srv-empty">
        <h3>Servidores</h3>
        <p>${OFFLINE_HINT[code]}</p>
        <p class="note">${esc(err.message)}</p>
        <div class="inline center">
          <button class="btn primary" data-srv-act="${running ? 'restart' : 'start'}">${running ? 'Renascer' : 'Despertar'} a Hornet</button>
          <button class="btn ghost" data-srv-act="retry">Tentar de novo</button>
        </div>
      </div>`);
    return;
  }
  if (!SRV.status.ready) {
    renderState('<div class="srv-empty"><h3>Servidores</h3><p>A Hornet está conectando ao Discord…</p><button class="btn ghost" data-srv-act="retry">Tentar de novo</button></div>');
    return;
  }
  SRV.guilds = await api('/api/hornet/guilds');
  if (!SRV.guilds.length) {
    renderState('<div class="srv-empty"><h3>Servidores</h3><p>A Hornet não está em nenhum servidor ainda. Use o <b>convite</b> (aba Ecos → cartão Convite).</p></div>');
    return;
  }
  const saved = localGet('painel.srv.gid');
  const sec = localGet('painel.srv.sec');
  if (sec && RENDER[sec]) SRV.section = sec;
  const target = SRV.guilds.some((g) => g.id === SRV.gid) ? SRV.gid : SRV.guilds.some((g) => g.id === saved) ? saved : SRV.guilds[0].id;
  await openGuild(target);
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-srv-act]');
  if (!b) return;
  const a = b.dataset.srvAct;
  if (a === 'retry') return loadServers();
  b.disabled = true;
  try {
    await api(`/api/bots/morgana/${a}`, {});
    renderState('<div class="srv-empty"><h3>Servidores</h3><p>A Hornet está despertando… (no Docker pode levar um minuto)</p></div>');
    // espera ficar pronta e tenta de novo
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      if (state.tab !== 'servidores') return;
      try {
        const s = await api('/api/hornet/status');
        if (s.ready) return loadServers();
      } catch {
        /* ainda não */
      }
    }
    loadServers();
  } catch (err) {
    alert(err.message);
    b.disabled = false;
  }
});

$('#srvSaveBtn').onclick = saveServer;
$('#srvUndoBtn').onclick = undoServer;
$('#srvReload').onclick = () => {
  if (confirmLeave()) loadServers();
};
window.addEventListener('beforeunload', (e) => {
  if (state.tab === 'servidores' && isDirty()) {
    e.preventDefault();
    e.returnValue = '';
  }
});
document.addEventListener('keydown', (e) => {
  if (state.tab === 'servidores' && (e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault();
    saveServer();
  }
});
