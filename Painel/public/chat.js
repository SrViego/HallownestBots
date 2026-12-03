/* 🕯️ Painel Hallownest — Knight › Chat (comandos, comandos próprios, moderação, registro)
 * Reaproveita os controles de servers.js (sw, num, txt, selectField, wordsArea, group, note, field, el).
 */
'use strict';

const KN = {
  data: null, // GET /api/bots/livebot/chat
  draft: null, // { settings, custom: [{name, aliases, response, vip, mod}] }
  orig: null,
  section: 'comandos',
  busy: false
};
const FORM_KN = { draft: () => KN.draft, changed: () => knUpdateSave() };

const KN_SECTIONS = [
  ['comandos', 'Comandos'],
  ['proprios', 'Comandos próprios'],
  ['moderacao', 'Moderação'],
  ['auto', 'Mensagens automáticas'],
  ['live', 'Ao começar a live'],
  ['registro', 'Registro']
];
const ACTION_OPTS = [['delete', 'Apagar a mensagem'], ['timeout', 'Timeout (silenciar por um tempo)'], ['ban', 'Banir']];
const ACTION_PAST = { delete: 'apagou', timeout: 'timeout', ban: 'baniu' };
const KIND_TXT = { spam: 'bot de viewer', word: 'palavra', link: 'link' };

function customToList(obj) {
  return Object.entries(obj || {}).map(([name, d]) => ({
    name,
    aliases: d.aliases || [],
    response: d.response || '',
    vip: !!(d.vip || d.subOnly || d.subscriber),
    mod: !!(d.mod || d.modOnly)
  }));
}
function listToCustom(list) {
  const out = {};
  for (const c of list) {
    const name = String(c.name || '').trim().toLowerCase().replace(/^!/, '');
    out[name] = { aliases: c.aliases, response: c.response, ...(c.vip ? { vip: true } : {}), ...(c.mod ? { mod: true } : {}) };
  }
  return out;
}

const knDirty = () => KN.draft && JSON.stringify(KN.draft) !== JSON.stringify(KN.orig);
function knConfirmLeave() {
  return !knDirty() || confirm('Há alterações não salvas no chat do Knight. Descartar?');
}

function knUpdateSave() {
  const d = knDirty();
  $('#kSave').classList.toggle('dirty', d);
  $('#kSaveMsg').className = 'save-msg';
  $('#kSaveMsg').textContent = d ? 'alterações não salvas' : 'tudo salvo';
  $('#kSaveBtn').disabled = !d || KN.busy;
  $('#kUndoBtn').disabled = !d || KN.busy;
}

async function knSave() {
  if (!knDirty()) return;
  KN.busy = true;
  knUpdateSave();
  $('#kSaveMsg').textContent = 'salvando…';
  const body = {};
  if (JSON.stringify(KN.draft.settings) !== JSON.stringify(KN.orig.settings)) body.settings = KN.draft.settings;
  if (JSON.stringify(KN.draft.custom) !== JSON.stringify(KN.orig.custom)) body.custom = listToCustom(KN.draft.custom);
  try {
    const r = await api('/api/bots/livebot/chat', body);
    if (r.settings) KN.data.settings = r.settings;
    if (r.custom) KN.data.custom = r.custom;
    KN.orig = { settings: clone(KN.data.settings), custom: customToList(KN.data.custom) };
    KN.draft = clone(KN.orig);
    KN.busy = false;
    knRender();
    $('#kSaveMsg').textContent = `✓ salvo — ${KN.data.running ? 'já vale no chat' : 'vale quando o Knight despertar'}`;
    $('#kSaveMsg').className = 'save-msg ok';
  } catch (err) {
    KN.busy = false;
    knUpdateSave();
    $('#kSaveMsg').textContent = `✗ ${err.message}`;
    $('#kSaveMsg').className = 'save-msg bad';
  }
}

/* ─────────────────────────── seções ─────────────────────────── */

const KN_RENDER = {
  comandos() {
    const d = KN.data;
    const disabled = new Set(val('settings.commands.disabled'));
    const save = () => put('settings.commands.disabled', [...disabled].sort());
    const groups = [];
    for (const c of d.catalog) {
      let g = groups.find((x) => x.name === c.group);
      if (!g) groups.push((g = { name: c.group, cmds: [] }));
      g.cmds.push(c);
    }
    const filter = el('input', { type: 'search', placeholder: 'procurar comando…', class: 'cmd-filter' });
    const box = el('div', { class: 'cmd-cats' });
    const draw = () => {
      box.innerHTML = '';
      const q = filter.value.trim().toLowerCase().replace(/^!/, '');
      for (const g of groups) {
        const shown = g.cmds.filter((c) => !q || c.name.includes(q) || c.aliases.some((a) => a.includes(q)) || c.desc.toLowerCase().includes(q));
        if (!shown.length) continue;
        const allOn = shown.every((c) => !disabled.has(c.name));
        box.append(el('div', { class: 'cmd-cat' },
          el('div', { class: 'cmd-cat-head' },
            el('h4', {}, g.name),
            el('button', { type: 'button', class: 'btn small ghost', onclick: () => { for (const c of shown) allOn ? disabled.add(c.name) : disabled.delete(c.name); save(); draw(); } }, allOn ? 'desligar todos' : 'ligar todos')),
          ...shown.map((c) => {
            const input = el('input', { type: 'checkbox' });
            input.checked = !disabled.has(c.name);
            const row = el('label', { class: `cmd-row${input.checked ? '' : ' off'}` },
              input, el('span', { class: 'track' }, el('i')),
              el('span', { class: 'cmd-name' }, `!${c.name}`),
              el('span', { class: 'cmd-desc' }, c.desc, c.mod ? el('span', { class: 'tag-mod' }, 'mods') : null),
              c.aliases.length ? el('span', { class: 'cmd-alias', title: c.aliases.map((a) => `!${a}`).join(' ') }, `+${c.aliases.length} apelido${c.aliases.length > 1 ? 's' : ''}`) : null);
            input.onchange = () => {
              input.checked ? disabled.delete(c.name) : disabled.add(c.name);
              row.classList.toggle('off', !input.checked);
              save();
            };
            return row;
          })));
      }
      if (!box.childElementCount) box.append(note('Nenhum comando com esse nome.'));
    };
    filter.oninput = draw;
    draw();
    return [
      group('Comandos do Knight',
        note('Escolha o que o Knight responde no chat. Desligado = ele ignora o comando (e todos os apelidos), e some do <code>!comandos</code>. Os marcados <b>mods</b> só respondem a moderadores.'),
        filter,
        box)
    ];
  },

  proprios() {
    const wrap = el('div', { class: 'ccmds' });
    const draw = () => {
      wrap.innerHTML = '';
      const list = val('custom');
      if (!list.length) wrap.append(note('Nenhum comando próprio. Exemplos: <code>!discord</code>, <code>!redes</code>, <code>!horario</code>.'));
      list.forEach((c, i) => {
        const upd = (k, v) => {
          list[i][k] = v;
          put('custom', list);
        };
        const name = el('input', { maxlength: 32, placeholder: 'nome', value: c.name, class: 'mono' });
        name.oninput = () => upd('name', name.value.trim().toLowerCase().replace(/^!/, ''));
        const aliases = el('input', { maxlength: 200, placeholder: 'apelidos (separados por vírgula)', value: c.aliases.join(', ') });
        aliases.oninput = () => upd('aliases', aliases.value.split(',').map((x) => x.trim().toLowerCase().replace(/^!/, '')).filter(Boolean));
        const resp = el('textarea', { rows: 2, maxlength: 450, placeholder: 'resposta (uma linha — o chat da Twitch não tem quebra de linha)' });
        resp.value = c.response;
        const count = el('span', { class: 'count' }, `${c.response.length}/450`);
        resp.oninput = () => {
          upd('response', resp.value.replace(/[\r\n]+/g, ' '));
          count.textContent = `${resp.value.length}/450`;
        };
        const mk = (k, label) => {
          const input = el('input', { type: 'checkbox' });
          input.checked = !!c[k];
          input.onchange = () => upd(k, input.checked);
          return el('label', { class: 'switch' }, input, el('span', { class: 'track' }, el('i')), el('span', {}, label));
        };
        wrap.append(el('div', { class: 'ccmd card' },
          el('div', { class: 'ccmd-head' },
            el('span', { class: 'pfx' }, '!'), name, aliases,
            el('button', { type: 'button', class: 'btn small danger', onclick: () => { if (confirm(`Apagar !${c.name || 'comando'}?`)) { list.splice(i, 1); put('custom', list); draw(); } } }, 'apagar')),
          resp,
          /SEU_CONVITE|edita data\/commands\.json/i.test(c.response) ? el('p', { class: 'note warnbox' }, '⚠ Ainda com o texto de exemplo — troque pelo link de verdade (enquanto isso ele não aparece no !comandos).') : null,
          el('div', { class: 'field-foot' },
            el('div', { class: 'varchips' }, el('span', { class: 'muted' }, 'inserir:'), ...['{user}', '{jogo}', '{meta}', '{mortes}'].map((v) => el('button', { type: 'button', class: 'vchip', onclick: () => insertAtCursor(resp, v) }, v))),
            count),
          el('div', { class: 'inline' }, mk('vip', 'Só sub/VIP'), mk('mod', 'Só mods'))));
      });
      if (list.length < 100) {
        wrap.append(el('button', {
          type: 'button',
          class: 'btn',
          onclick: () => {
            put('custom', [...list, { name: '', aliases: [], response: '', vip: false, mod: false }]);
            draw();
            wrap.querySelector('.ccmd:last-of-type input')?.focus();
          }
        }, '+ novo comando'));
      }
    };
    draw();
    return [group('Comandos próprios', note('Respostas fixas (links, horário, regras…). Não podem ter o nome de um comando do Knight.'), wrap)];
  },

  moderacao() {
    const t = KN.data.token || {};
    const needScopes = t.missingModScopes?.length > 0;
    const timeoutRow = el('div');
    const drawTimeout = () => {
      timeoutRow.innerHTML = '';
      const any = ['wordsAction', 'spamAction', 'linksAction'].some((k) => val(`settings.moderation.${k}`) === 'timeout');
      if (any) {
        const mins = el('input', { type: 'number', min: 1, max: 20160, value: Math.round(val('settings.moderation.timeoutSec') / 60) });
        mins.oninput = () => {
          const n = Math.round(Number(mins.value));
          if (n >= 1) put('settings.moderation.timeoutSec', Math.min(20160, n) * 60);
        };
        timeoutRow.append(field('Duração do timeout', el('div', { class: 'inline' }, mins, el('span', { class: 'muted' }, 'minutos'))));
      }
    };
    drawTimeout();

    // testar uma mensagem com o que está NA TELA (sem salvar)
    const tIn = el('input', { placeholder: 'cole uma mensagem pra testar — ex.: Best viewers on streamboo .com' });
    const tOut = el('p', { class: 'note' }, ' ');
    const runTest = async () => {
      if (!tIn.value.trim()) return (tOut.textContent = ' ');
      try {
        const r = await api('/api/bots/livebot/chattest', { text: tIn.value, settings: KN.draft.settings });
        if (!r.hit) {
          tOut.className = 'note ok';
          tOut.textContent = r.enabled ? '✓ passaria — nada a fazer.' : '✓ passaria (e a moderação está desligada).';
        } else {
          tOut.className = 'note bad';
          tOut.textContent = `✗ ${r.hit.reason} → ${ACTION_OPTS.find((a) => a[0] === r.hit.action)[1].toLowerCase()}${r.enabled ? '' : ' (se a moderação estivesse ligada)'}`;
        }
      } catch (err) {
        tOut.className = 'note bad';
        tOut.textContent = err.message;
      }
    };
    let tTimer;
    tIn.oninput = () => {
      clearTimeout(tTimer);
      tTimer = setTimeout(runTest, 250);
    };

    return [
      group('Moderação automática',
        sw('settings.moderation.enabled', 'Ligar a moderação automática'),
        needScopes
          ? el('div', { class: 'note warnbox' },
              '⚠ O token do bot não tem permissão pra moderar (',
              el('code', {}, t.missingModScopes.join(', ')),
              '). Vá em ', el('b', {}, 'Ecos → Token da Twitch → ligar renovação automática'),
              ' e autorize de novo — a autorização nova já pede essas permissões.')
          : null,
        note(`O <b>bot precisa ser moderador</b> do canal: no chat, digite <code>/mod ${esc(KN.data.bot || 'nomedobot')}</code>. Moderadores e a dona do canal nunca são afetados.`)),
      group('Bots que vendem viewers',
        sw('settings.moderation.spamBots', 'Detectar "Best viewers on streamboo .com" e parecidos', 'Pega os disfarces comuns: letras de outros alfabetos, espaços no link, "remove the space"…'),
        selectField('settings.moderation.spamAction', 'O que fazer', ACTION_OPTS, { onChange: drawTimeout }),
        wordsArea('settings.moderation.extraSpam', 'Sites ou frases extras de spam', { placeholder: 'ex.: viewershop', help: 'Um por linha. Quem mandar mensagem com isso é tratado como bot de viewer.' })),
      group('Palavras proibidas',
        wordsArea('settings.moderation.words', 'Palavras', { placeholder: 'uma por linha', help: 'Palavra inteira, sem ligar pra maiúsculas ou acentos. Frases com espaço também valem.' }),
        selectField('settings.moderation.wordsAction', 'O que fazer', ACTION_OPTS, { onChange: drawTimeout })),
      group('Links',
        sw('settings.moderation.links', 'Bloquear links (menos os sites permitidos)'),
        selectField('settings.moderation.linksAction', 'O que fazer', ACTION_OPTS, { onChange: drawTimeout }),
        wordsArea('settings.moderation.allowedDomains', 'Sites permitidos', { placeholder: 'twitch.tv\nyoutube.com', help: 'Um por linha. Subdomínios valem (clips.twitch.tv…).' }),
        sw('settings.moderation.exemptSubs', 'Subs e VIPs podem mandar links')),
      group('Geral',
        timeoutRow,
        sw('settings.moderation.warn', 'Avisar no chat quando agir', 'Ex.: "@fulano, mensagem apagada: palavra proibida". Bots de viewer são banidos em silêncio.')),
      group('Testar', field(null, tIn, 'Usa o que está na tela, mesmo sem salvar.'), tOut)
    ];
  },

  auto() {
    const wrap = el('div', { class: 'stack' });
    const draw = () => {
      wrap.innerHTML = '';
      const list = val('settings.autoMessages.messages');
      if (!list.length) wrap.append(note('Nenhuma mensagem ainda. Ex.: “Entra no Discord do hall: …” · “Curtiu? !pix pra apoiar a live”.'));
      list.forEach((m, i) => {
        const t = el('textarea', { rows: 2, maxlength: 450 });
        t.value = m;
        const count = el('span', { class: 'count' }, `${m.length}/450`);
        t.oninput = () => {
          list[i] = t.value.replace(/[\r\n]+/g, ' ');
          put('settings.autoMessages.messages', list);
          count.textContent = `${t.value.length}/450`;
        };
        wrap.append(el('div', { class: 'card stack' },
          el('div', { class: 'inline' }, el('b', {}, `#${i + 1}`), el('span', { style: 'flex:1' }),
            el('button', { type: 'button', class: 'btn small danger', onclick: () => { list.splice(i, 1); put('settings.autoMessages.messages', list); draw(); } }, 'apagar')),
          t,
          el('div', { class: 'field-foot' },
            el('div', { class: 'varchips' }, el('span', { class: 'muted' }, 'inserir:'), ...['{jogo}', '{meta}', '{mortes}'].map((v) => el('button', { type: 'button', class: 'vchip', onclick: () => insertAtCursor(t, v) }, v))),
            count)));
      });
      if (list.length < 30) wrap.append(el('button', { type: 'button', class: 'btn', onclick: () => { put('settings.autoMessages.messages', [...list, '']); draw(); wrap.querySelector('.card:last-of-type textarea')?.focus(); } }, '+ nova mensagem'));
    };
    draw();
    return [
      group('Mensagens automáticas',
        sw('settings.autoMessages.enabled', 'Mandar mensagens automáticas no chat'),
        el('div', { class: 'two' },
          num('settings.autoMessages.intervalMin', 'A cada', { min: 2, max: 240, suffix: 'minutos' }),
          num('settings.autoMessages.minLines', 'Só se o chat teve pelo menos', { min: 0, max: 200, suffix: 'mensagens' })),
        note('As mensagens vão em rodízio (1ª, 2ª, 3ª… e volta). Com o chat parado o Knight fica quieto — não fala sozinho com a live offline.')),
      group('Mensagens', wrap)
    ];
  },

  live() {
    const statusBox = el('p', { class: 'note' }, 'verificando…');
    api('/api/live')
      .then((s) => {
        statusBox.innerHTML = s.error
          ? `⚠ ${esc(s.error)}`
          : s.live
            ? `🔴 <b>Ao vivo agora</b> — ${esc(s.game || '')} · ${esc(s.title || '')}`
            : `⚫ Offline · o painel checa a cada minuto${s.lastStart ? ` · última live detectada ${new Date(s.lastStart.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : ''}`;
      })
      .catch(() => (statusBox.textContent = ''));
    return [
      group('Quando uma live nova começar',
        sw('settings.liveStart.resetCounters', 'Zerar os contadores (mortes, vitórias, hype)'),
        sw('settings.liveStart.resetRequests', 'Zerar a fila de pedidos'),
        sw('settings.liveStart.resetThanks', 'Zerar os agradecimentos'),
        note('Quem percebe a live é o <b>painel</b> (a cada minuto), então funciona até com o Knight desligado. Cada live só zera uma vez — reiniciar o painel no meio da live não zera de novo.'),
        note('O aviso no Discord fica na Hornet: <b>Servidores → Live na Twitch</b>.'),
        statusBox)
    ];
  },

  registro() {
    const list = el('div', { class: 'modlog' });
    const draw = () => {
      list.innerHTML = '';
      const log = KN.data.modlog || [];
      if (!log.length) {
        list.append(note('Nada ainda. Quando o Knight apagar, silenciar ou banir alguém, aparece aqui.'));
        return;
      }
      for (const e of log) {
        list.append(el('div', { class: `ml-row${e.ok ? '' : ' fail'}` },
          el('span', { class: 'ml-time', title: new Date(e.t).toLocaleString('pt-BR') }, new Date(e.t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })),
          el('span', { class: `ml-act ${e.action}` }, ACTION_PAST[e.action] || e.action),
          el('span', { class: 'ml-user' }, e.user),
          el('span', { class: 'ml-kind' }, KIND_TXT[e.kind] || e.kind),
          el('span', { class: 'ml-text', title: e.text }, e.ok ? e.text : `não conseguiu: ${e.error}`)));
      }
    };
    draw();
    KN.redrawLog = draw;
    return [group('Registro da moderação', note('As últimas 100 ações, mais recentes primeiro. Atualiza sozinho.'), list)];
  }
};

/* ─────────────────────────── render / carga ─────────────────────────── */

function knRender() {
  FORM = FORM_KN;
  const nav = $('#kNav');
  nav.innerHTML = '';
  for (const [id, label] of KN_SECTIONS) {
    const n = id === 'registro' ? (KN.data.modlog || []).filter((e) => Date.now() - e.t < 864e5).length : 0;
    nav.append(el('button', {
      type: 'button',
      class: 'srv-tab',
      'aria-current': String(id === KN.section),
      onclick: () => {
        KN.section = id;
        localSet('painel.kn.sec', id);
        knRender();
        $('#kBody').scrollTop = 0;
      }
    }, label, n ? el('span', { class: 'badge', title: 'nas últimas 24h' }, String(n)) : null));
  }
  const body = $('#kBody');
  body.innerHTML = '';
  body.append(...KN_RENDER[KN.section]().filter(Boolean));
  knUpdateSave();
}

async function loadChat() {
  const sec = localGet('painel.kn.sec');
  if (sec && KN_RENDER[sec]) KN.section = sec;
  $('#kBody').innerHTML = '<p class="note">carregando…</p>';
  try {
    KN.data = await api('/api/bots/livebot/chat');
  } catch (err) {
    $('#kBody').innerHTML = `<p class="note bad">✗ ${esc(err.message)}</p>`;
    return;
  }
  KN.orig = { settings: clone(KN.data.settings), custom: customToList(KN.data.custom) };
  KN.draft = clone(KN.orig);
  knRender();
}

/** chamado pelo SSE quando o Knight age */
function knModlog(entry) {
  if (!KN.data) return;
  KN.data.modlog = [entry, ...(KN.data.modlog || [])].slice(0, 100);
  if (state.tab === 'chat' && KN.section === 'registro') KN.redrawLog?.();
}

$('#kSaveBtn').onclick = knSave;
$('#kUndoBtn').onclick = () => {
  KN.draft = clone(KN.orig);
  knRender();
};
window.addEventListener('beforeunload', (e) => {
  if (state.tab === 'chat' && knDirty()) {
    e.preventDefault();
    e.returnValue = '';
  }
});
document.addEventListener('keydown', (e) => {
  if (state.tab === 'chat' && (e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault();
    knSave();
  }
});
