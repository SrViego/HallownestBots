# 🕯️ Painel Hallownest

Interface web que junta os três bots (Hornet, Knight e Quirrel) num lugar só.

```sh
cd ~/Documentos/HallownestBots/Painel
npm start          # → http://127.0.0.1:7777
npm run open       # idem, e abre o navegador
npm test           # testes (node --test)
npm run lint       # ESLint
npm run check      # node --check no servidor e no front-end
```

Sem dependências em tempo de execução (só Node ≥ 20); ESLint é só pra desenvolvimento.

**CI:** o workflow `.github/workflows/ci.yml` deste repo roda em push na `main` e em pull requests.
Ele baixa os submódulos (os testes usam `LiveBot/src/catalog`) e executa, em `Painel/`:
`npm ci` → `npm run lint` → `npm run check` → `npm test` (Node 22).

## Onde ele escuta

| Endereço | Quem acessa | O quê |
|----------|-------------|-------|
| `127.0.0.1:7777` | só este PC | painel completo |
| `<tailscale>:7777` | só os teus aparelhos no Tailscale | painel completo (liga sozinho quando existe `tailscale0`; `PAINEL_TAILSCALE=0` desliga) |
| `0.0.0.0:7778` | rede de casa / Tailscale | **só leitura**: overlays do OBS (contadores e pedidos) — `PAINEL_OVERLAY_PORT=0` desliga |

O painel recusa qualquer `Host` que não seja um desses (proteção contra DNS rebinding) e pedidos POST de outras origens.
**Nunca exponha o painel na internet**: ele liga/desliga processos e escreve tokens.

## Abas

### Ecos (todos)
Logs ao vivo com as cores de cada bot, filtro, "só erros" e "rastros de erro" (esconde as pilhas Java/Node).
Coluna da direita com o estado de cada bot (não fecha o que estiver aberto ao atualizar).

- **Hornet:** convite (servidores reais quando ela está ligada), containers Docker, métricas do dia, SQLite.
- **Knight:** token da Twitch (dias restantes, renovação automática), live, contadores `− / + / zerar`,
  fila de pedidos (`✕` por pedido e **zerar pedidos** — funciona com ele ligado ou desligado), agradecimentos.
- **Quirrel:** memória, notas, diário + conversa pelo navegador e botões rápidos.

### Ajustes (todos)
Formulário gerado de `src/schema.js`. Só as chaves do schema são escritas; o resto do `.env` fica intacto.
Tokens e senhas **nunca** voltam ao navegador ("guardado"; vazio = manter). `.env` muda → **Renascer**.
Inclui **Nome do bot** (vira o nome em todos os textos).

### Servidores (Hornet)
Configuração por servidor do Discord, estilo dashboard — vale **na hora**, sem reiniciar:
visão geral (permissões da bot), boas-vindas e saída (mensagem própria com variáveis, prévia, DM, teste),
cargos automáticos, níveis/XP (cargos por nível), comandos liga/desliga, comandos próprios, moderação automática,
registro de eventos, punições (DM), **live na Twitch**, **cargos por reação**, **sorteios**, canais e extras.

O painel fala com a API interna da Hornet (`127.0.0.1:7790`) com a senha `PANEL_API_TOKEN`, que ele mesmo gera
no `Morgana/.env` — o navegador nunca vê essa senha.

### Chat (Knight)
Comandos nativos liga/desliga, comandos próprios (`data/commands.json`), moderação automática (palavras,
bots de venda de viewers, links — com caixa de **testar mensagem**), mensagens automáticas, o que zerar
**ao começar a live**, e o registro das ações (ao vivo). Grava em `LiveBot/data/chat-settings.json`;
o Knight relê sozinho.

## Detector de live

`src/live-watch.js` pergunta à Twitch a cada minuto se o canal do Knight está ao vivo (com o token dele).
Numa live **nova** (uma vez por live, mesmo se o painel reiniciar): zera o que o Knight pediu e manda a Hornet
avisar no Discord (se ela estiver ligada). Com o Knight desligado, o painel também renova o token quando vence.
Estado em `data/live.json` · `GET /api/live`.

## Overlays do OBS (fonte de navegador, fundo transparente)

- **Contadores:** `/overlay?c=morte` — monte o link em Knight → Ajustes → *Overlay animado*.
  Parâmetros: `c=morte,win,hype` · `tema=pharloom` · `rotulo=0` · `jogo=1` · `dir=v` · `tam=1.5`.
- **Fila de pedidos:** `/pedidos?n=3` — `n` (1–10) · `tema` · `tam` · `vazio=1` · `quem=0`.

No outro PC use a porta **7778** (rede de casa: `http://192.168.0.9:7778/…`; Tailscale: `http://<nome>.ts.net:7778/…`).

## Serviços (instalados neste PC)

```sh
systemctl --user status|restart hallownest-painel     # painel (sobe no login)
journalctl --user -u hallownest-painel -f
systemctl --user start hallownest-backup              # backup agora
```

Atalho "Painel Hallownest" no menu (`scripts/abrir.sh`). Pelo serviço, use **Descansar** no painel em vez de Ctrl+C.
Em modo Docker a Hornet continua rodando se o painel fechar.

## Backup

`scripts/backup.js` — Hornet (SQLite consistente + `quick_check`), dados do Knight/Quirrel, painel e `.env`.
Timer diário às 4h → `~/Backups/HallownestBots/AAAA-MM-DD_HHMM` (guarda 14) e, com `HALLOWNEST_BACKUP_REMOTE`,
também na nuvem via **rclone** (aqui: Proton Drive, pasta `Backups Hallownest (auto)`, guarda 30 dias).
A limpeza da nuvem só apaga pastas com nome de backup.

Variáveis (`systemctl --user edit hallownest-backup`): `HALLOWNEST_BACKUP_DIR` · `_KEEP` · `_ENV=0` ·
`_REMOTE` · `_REMOTE_DAYS`. O backup inclui os `.env` (tokens): pastas 700, ficheiros 600.

## Código

| | |
|--|--|
| `src/server.js` | HTTP + SSE, processos, Docker, rotas |
| `src/bots.js` / `src/schema.js` / `src/settings.js` | bots, campos de Ajustes, leitura/escrita do `.env` |
| `src/hornet.js` | ponte com a API interna da Hornet |
| `src/knight.js` | validação do que vai pro Knight |
| `src/live-watch.js` | detector de live + renovação do token |
| `src/twitch-*.js` / `src/discord-app.js` | token da Twitch, convite do Discord |
| `public/app.js` · `servers.js` · `chat.js` | front-end (sem framework) |
| `public/overlay.html` · `pedidos.html` | overlays do OBS |
| `scripts/backup.js` | backup |

Temas: **Hallownest** / **Pharloom** (botão no topo ou `?reino=pharloom`). Arte própria; fontes Cinzel e
Cormorant Garamond (SIL OFL) em `public/fonts/`.
