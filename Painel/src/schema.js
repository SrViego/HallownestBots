/**
 * O que cada bot deixa configurar pelo painel (aba "Ajustes").
 *
 * Tipos:
 *   text      texto simples                     (vazio → linha comentada = "não definido")
 *   secret    token/senha — nunca volta ao navegador
 *   bool      on/off com os valores EXATOS que o bot espera + default quando não definido
 *   number    inteiro; `scale` converte (ex.: segundos na tela → ms no .env)
 *   select    lista fechada
 *   snowflake ID do Discord (ou lista separada por vírgula se `multi`)
 *   url       http(s):// (ou ws:// se `ws`)
 *
 * `keepEmpty`: vazio é um valor real (ex.: MUSIC_FALLBACK_SOURCE= desliga) — não comenta a linha.
 * `normalize`: limpeza antes de gravar.
 */

const twitchToken = (v) => {
  const t = v.trim().replace(/^oauth:/i, '').replace(/[&#].*$/, '').trim();
  return t ? `oauth:${t}` : '';
};
const twitchLogin = (v) => v.trim().replace(/^[@#]/, '').toLowerCase();

const SCHEMA = {
  /* ═══════════════════════ Morgana ═══════════════════════ */
  morgana: [
    {
      id: 'discord',
      title: 'Discord',
      fields: [
        {
          key: 'DISCORD_TOKEN', type: 'secret', required: true, label: 'Token do bot',
          help: 'discord.com/developers/applications → teu app → Bot → Reset Token.'
        },
        {
          key: 'DISCORD_GUILD_ID', type: 'snowflake', multi: true, label: 'ID do(s) servidor(es)',
          placeholder: '123456789012345678',
          help: 'Registra os comandos / na hora nesse servidor. Vários: separa por vírgula. (Discord → botão direito no servidor → Copiar ID; precisa do Modo Desenvolvedor.)'
        },
        {
          key: 'SLASH_REGISTER', type: 'select', label: 'Onde registrar os comandos /', def: 'both',
          options: [
            ['both', 'Servidor + global (padrão)'],
            ['guild', 'Só no servidor (instantâneo)'],
            ['global', 'Global — qualquer servidor (demora até ~1h)']
          ],
          help: 'Pra um bot público, "global" faz os comandos aparecerem em todos os servidores onde ele entrar.'
        },
        { key: 'COMMAND_PREFIX', type: 'text', label: 'Prefixo dos comandos', placeholder: '!', max: 5 }
      ]
    },
    {
      id: 'canais',
      title: 'Canais',
      note: 'Botão direito no canal → Copiar ID do canal. Valem pro servidor onde o canal está; outros servidores usam !config.',
      fields: [
        { key: 'WELCOME_CHANNEL_ID', type: 'snowflake', label: 'Boas-vindas' },
        { key: 'GOODBYE_CHANNEL_ID', type: 'snowflake', label: 'Despedidas' },
        { key: 'POKEMON_CHANNEL_ID', type: 'snowflake', label: 'Pokémon', help: 'Padrão pro teu servidor. Cada servidor também pode usar !config pokemon #canal.' },
        { key: 'BAKERY_CHANNEL_ID', type: 'snowflake', label: 'Padaria', help: 'Padrão pro teu servidor. Cada servidor também pode usar !config padaria #canal.' },
        { key: 'WELCOME_GIF_URL', type: 'url', label: 'GIF de boas-vindas', help: 'Vazio = sorteia um dos GIFs do tema.' },
        { key: 'GOODBYE_GIF_URL', type: 'url', label: 'GIF de despedida' }
      ]
    },
    {
      id: 'musica',
      title: 'Música (Lavalink)',
      fields: [
        {
          key: 'LAVALINK_PASSWORD', type: 'secret', label: 'Senha do Lavalink',
          help: 'Obrigatória pra música. Inventa uma senha forte — o Docker usa a mesma no Lavalink.'
        },
        { key: 'LAVALINK_DEFAULT_VOLUME', type: 'number', label: 'Volume inicial (%)', min: 1, max: 150, placeholder: '80' },
        {
          key: 'LAVALINK_SEARCH_SOURCE', type: 'select', label: 'Onde procurar músicas', def: 'ytsearch',
          options: [['ytsearch', 'YouTube'], ['ytmsearch', 'YouTube Music'], ['scsearch', 'SoundCloud']]
        },
        {
          key: 'MUSIC_FALLBACK_SOURCE', type: 'select', keepEmpty: true, label: 'Se uma faixa falhar', def: 'scsearch',
          options: [['scsearch', 'Tentar no SoundCloud'], ['ytmsearch', 'Tentar no YouTube Music'], ['', 'Não tentar (pula)']]
        },
        { key: 'LAVALINK_HOST', type: 'text', label: 'Host do Lavalink', placeholder: '127.0.0.1', advanced: true, help: 'No Docker é ignorado (usa o container).' },
        { key: 'LAVALINK_PORT', type: 'number', label: 'Porta do Lavalink', min: 1, max: 65535, placeholder: '2333', advanced: true },
        { key: 'LAVALINK_SECURE', type: 'bool', on: 'true', off: 'false', def: false, label: 'Lavalink com TLS (wss)', advanced: true },
        { key: 'LAVALINK_SEARCH_FALLBACKS', type: 'text', label: 'Ordem de busca de reserva', placeholder: 'ytsearch,ytmsearch,scsearch', advanced: true }
      ]
    },
    {
      id: 'youtube',
      title: 'YouTube e Spotify',
      note: 'Só valem no modo Docker (vão pro container do Lavalink). Detalhes: Morgana/docs/MUSICA-YOUTUBE.md',
      fields: [
        { key: 'YT_CIPHER_URL', type: 'url', label: 'Servidor de cipher do YouTube', placeholder: 'http://yt-cipher:8001 (padrão)' },
        { key: 'YT_CIPHER_PASSWORD', type: 'secret', label: 'Senha do cipher' },
        {
          key: 'YOUTUBE_OAUTH_ENABLED', type: 'bool', on: 'true', off: 'false', def: false, label: 'Login no YouTube (OAuth)',
          help: 'Use SÓ uma conta Google descartável — risco de ban.'
        },
        { key: 'YOUTUBE_OAUTH_REFRESH_TOKEN', type: 'secret', label: 'Refresh token do YouTube' },
        { key: 'SPOTIFY_ENABLED', type: 'bool', on: 'true', off: 'false', def: false, label: 'Aceitar links do Spotify' },
        { key: 'SPOTIFY_CLIENT_ID', type: 'text', label: 'Spotify Client ID', help: 'developer.spotify.com/dashboard → Create app.' },
        { key: 'SPOTIFY_CLIENT_SECRET', type: 'secret', label: 'Spotify Client Secret' }
      ]
    },
    {
      id: 'dados',
      title: 'Dados',
      advanced: true,
      fields: [
        { key: 'METRICS_RETENTION_DAYS', type: 'number', label: 'Guardar métricas por (dias)', min: 1, max: 365, placeholder: '14' },
        { key: 'DATA_BACKUP_KEEP', type: 'number', label: 'Backups a manter', min: 1, max: 500, placeholder: '14' }
      ]
    }
  ],

  /* ═══════════════════════ LiveBot ═══════════════════════ */
  livebot: [
    {
      id: 'twitch',
      title: 'Twitch',
      fields: [
        { key: 'TWITCH_CHANNEL', type: 'text', required: true, label: 'Canal da live', normalize: twitchLogin, placeholder: 'teunick', max: 25 },
        { key: 'TWITCH_USERNAME', type: 'text', required: true, label: 'Conta do bot', normalize: twitchLogin, max: 25, help: 'A conta que fala no chat (tem de ser a mesma que gerou o token).' },
        {
          key: 'TWITCH_OAUTH', type: 'secret', required: true, label: 'Token do bot', normalize: twitchToken,
          help: 'O trecho depois de access_token= — o "oauth:" e o "&" do fim são arrumados sozinhos.'
        },
        { key: 'TWITCH_CLIENT_ID', type: 'text', label: 'Client ID do app', max: 60, help: 'dev.twitch.tv/console → teu app. Tem de ser o mesmo app que gerou o token.' },
        {
          key: 'TWITCH_CLIENT_SECRET', type: 'secret', label: 'Client Secret do app', max: 80,
          help: 'Só pra renovação automática do token. dev.twitch.tv/console → teu app → Gerenciar → Novo segredo.'
        },
        {
          key: 'TWITCH_REFRESH_TOKEN', type: 'secret', label: 'Token de renovação', advanced: true,
          help: 'Criado pelo botão "conectar com renovação automática" no card do token. Apague pra desligar a renovação.'
        }
      ]
    },
    {
      id: 'pix',
      title: 'PIX',
      fields: [
        {
          key: 'PIX_KEY', type: 'text', label: 'Chave PIX ou link do LivePix', max: 200,
          placeholder: 'chave aleatória ou https://livepix.gg/…',
          help: 'Aparece no chat pra todo mundo com !pix. Use chave aleatória ou link — nunca CPF ou telefone.'
        }
      ]
    },
    {
      id: 'obs',
      title: 'OBS',
      fields: [
        { key: 'OBS_ENABLED', type: 'bool', on: '1', off: '0', def: false, label: 'Ligar integração com o OBS' },
        {
          key: 'OBS_PASSWORD', type: 'secret', label: 'Senha do WebSocket',
          help: 'No OBS: Ferramentas → Configurações do servidor WebSocket → Mostrar informações de conexão.'
        },
        { key: 'OBS_URL', type: 'url', ws: true, label: 'Endereço do OBS', placeholder: 'ws://127.0.0.1:4455 (padrão)', advanced: true, help: 'Só muda se o OBS estiver noutro PC.' }
      ]
    },
    {
      id: 'chat',
      title: 'Chat',
      fields: [
        { key: 'SILENT_JOIN', type: 'bool', on: '1', off: '0', def: false, label: 'Entrar no chat sem mandar mensagem' },
        { key: 'JOIN_MESSAGE', type: 'text', label: 'Mensagem ao entrar', max: 400, placeholder: '✦ Live no ar · {jogo} · !comandos', help: '{jogo} vira o jogo atual. Vazio = mensagem padrão.' },
        { key: 'FIRST_CHAT_GREET', type: 'bool', on: '1', off: '0', def: false, label: 'Dar boas-vindas na 1ª mensagem de cada pessoa' },
        { key: 'VISITOR_GREET', type: 'bool', on: '1', off: '0', def: true, label: 'Avisar revisitas ("3ª visita no hall")' },
        { key: 'COMMAND_PREFIX', type: 'text', label: 'Prefixo dos comandos', placeholder: '!', max: 5 },
        { key: 'COMMAND_COOLDOWN_MS', type: 'number', scale: 1000, label: 'Espera entre o mesmo comando (s)', min: 0, max: 600, placeholder: '3' },
        { key: 'USER_COOLDOWN_MS', type: 'number', scale: 1000, label: 'Espera por pessoa (s)', min: 0, max: 600, placeholder: '5', help: '0 desliga.' }
      ]
    },
    {
      id: 'apoios',
      title: 'Agradecimentos e enquetes',
      fields: [
        { key: 'ALERTS_FOLLOW', type: 'bool', on: '1', off: '0', def: true, label: 'Agradecer follows' },
        { key: 'ALERTS_DONATION_AUTO', type: 'bool', on: '1', off: '0', def: true, label: 'Agradecer quando alguém diz que mandou PIX' },
        { key: 'DONATION_THANK_COOLDOWN_MS', type: 'number', scale: 1000, label: 'Espera entre agradecimentos à mesma pessoa (s)', min: 0, max: 3600, placeholder: '60' },
        { key: 'POLL_DURATION_SEC', type: 'number', label: 'Duração do !poll (s)', min: 15, max: 1800, placeholder: '60' },
        { key: 'PRED_DURATION_SEC', type: 'number', label: 'Duração do !pred (s)', min: 30, max: 1800, placeholder: '60' }
      ]
    },
    {
      id: 'clips',
      title: 'Lembrete de clip',
      fields: [
        { key: 'CLIP_REMINDER', type: 'bool', on: '1', off: '0', def: true, label: 'Lembrar o chat de clipar' },
        { key: 'CLIP_REMINDER_MS', type: 'number', scale: 60000, label: 'A cada (min)', min: 5, max: 240, placeholder: '30' },
        { key: 'CLIP_REMINDER_MSG', type: 'text', label: 'Mensagem', max: 300, placeholder: 'Clipa o momento se curtiu! 🎬' }
      ]
    },
    {
      id: 'outros',
      title: 'Outros',
      advanced: true,
      fields: [
        { key: 'SESSION_SUMMARY_CHAT', type: 'bool', on: '1', off: '0', def: false, label: 'Mandar resumo no chat ao desligar' },
        { key: 'LIVEBOT_THEME', type: 'select', label: 'Cores no terminal', def: 'coral', options: [['coral', 'Coral'], ['void', 'Vazio'], ['pale', 'Pálido'], ['moss', 'Musgo']] },
        { key: 'DASHBOARD', type: 'bool', on: '1', off: '0', def: true, label: 'Linha de status (▸ ⏱ 🎮 💀…)' },
        { key: 'LIVEPIX_WEBHOOK_PORT', type: 'number', label: 'Porta do webhook LivePix', min: 0, max: 65535, placeholder: '0 (desligado)', help: 'Avançado: precisa de túnel (ngrok etc.).' },
        { key: 'LIVEPIX_WEBHOOK_SECRET', type: 'secret', label: 'Segredo do webhook' },
        { key: 'LIVEPIX_ANNOUNCE_META', type: 'bool', on: '1', off: '0', def: false, label: 'Anunciar a meta depois de doação via webhook' }
      ]
    }
  ],

  /* ═══════════════════════ Quirrel ═══════════════════════ */
  quirrel: [
    {
      id: 'conversa',
      title: 'Conversa',
      fields: [
        { key: 'USER_NAME', type: 'text', label: 'Como te chamar', max: 40, placeholder: 'viajante', help: 'O /nome no chat também muda.' },
        {
          key: 'QUIRREL_THEME', type: 'select', label: 'Cores', def: 'moss',
          options: [['moss', 'Greenpath'], ['void', 'Abismo'], ['pale', 'Corte pálida'], ['coral', 'Coral'], ['dirt', 'Dirtmouth']],
          help: 'Se já usaste /tema no chat, essa escolha vale mais.'
        }
      ]
    },
    {
      id: 'ia',
      title: 'Cérebro (xAI / Grok)',
      note: 'Sem chave, o Quirrel responde com o modo local. Com chave, o teu nome, as últimas notas e o humor vão junto pra API.',
      fields: [
        { key: 'XAI_API_KEY', type: 'secret', label: 'Chave da API', help: 'console.x.ai → API Keys.' },
        { key: 'XAI_MODEL', type: 'text', label: 'Modelo', placeholder: 'grok-3-mini', max: 60, advanced: true },
        { key: 'XAI_TIMEOUT_MS', type: 'number', scale: 1000, label: 'Desistir da API depois de (s)', min: 3, max: 120, placeholder: '30', advanced: true }
      ]
    }
  ]
};

module.exports = { SCHEMA };
