# 🕯️ Painel Hallownest

Interface web **local** que junta os três bots num lugar só.

```sh
cd ~/Documentos/HallownestBots/Painel
npm start          # → http://127.0.0.1:7777
npm run open       # idem, e abre o navegador
PAINEL_PORT=8080 npm start
```

Sem dependências (só Node ≥ 20). Escuta **só em 127.0.0.1**.

## O que faz

| | |
|--|--|
| ▶ / ■ / ↻ | inicia, para e reinicia cada bot (ou todos) |
| Console | logs ao vivo com as cores do tema de cada bot, filtro e "só erros" |
| Quirrel | conversa direto pelo navegador (+ atalhos `/oi` `/notas` `/foco 25`…) |
| LiveBot | jogo atual, roteiro, mortes/wins, meta, fila de pedidos; a linha de status (`▸ ⏱ │ 🎮 │ 💀…`) vira uma barra fixa |
| Morgana | métricas do dia (`data/metrics`), tamanho do SQLite, backups; modo **Node local** ou **Docker** (`docker compose up -d` / `down` + logs) |
| `.env` | mostra se cada variável está definida — **nunca** os valores |
| auto | marca um bot para iniciar junto com o painel |

- Fechar o painel (Ctrl+C) para os bots em modo local. Em modo Docker a Morgana
  continua rodando (é o `restart: unless-stopped` do compose).
- Morgana em modo local não tem música, a menos que o Lavalink esteja rodando à parte.
- Preferências (modo, auto) ficam em `Painel/data/painel.json`.
- Abre num bot específico: `http://127.0.0.1:7777/#quirrel`

## Serviço + atalho (já instalados neste PC)

- `~/.config/systemd/user/hallownest-painel.service` — sobe o painel no login.
  ```sh
  systemctl --user status|restart|stop hallownest-painel
  journalctl --user -u hallownest-painel -f
  systemctl --user disable --now hallownest-painel   # desligar de vez
  ```
- `~/.local/share/applications/hallownest-painel.desktop` — "Painel Hallownest" no menu
  (clique direito: atalhos pra Quirrel / LiveBot / Morgana). Usa `scripts/abrir.sh`,
  que liga o serviço se ele estiver parado e abre o navegador.

Se usar o painel pelo serviço, use o **Parar** do painel, não Ctrl+C:
`systemctl --user stop` também para os bots locais com calma.

## Temas

Botão no topo: **Hallownest** (azul pálido, vazio) ou **Pharloom** (carmesim e seda dourada).
Também por URL: `http://127.0.0.1:7777/?reino=pharloom#morgana`.
Arte (brasão, emblemas, ornamentos) é própria; fontes Cinzel e Cormorant Garamond (SIL OFL) ficam em `public/fonts/`.

## Ajustes (aba "Ajustes", todos os bots)

Cada bot tem um formulário com as configurações dele — definido em `src/schema.js`
(rótulo, ajuda, tipo, valores que o bot espera, mínimo/máximo).

- Só as chaves do schema podem ser escritas; o resto do `.env` (comentários incluídos) fica intacto.
- Tokens e senhas **nunca** voltam ao navegador: só aparece "guardado". Vazio = manter.
- Bot sem `.env`? O primeiro "Salvar" cria a partir do `.env.example` (permissão 600).
- Validação: IDs do Discord, URLs, números com mín./máx.; o token da Twitch é arrumado sozinho (`oauth:` / `&`).
- `.env` → precisa **Renascer**. Cenas do OBS (LiveBot, `data/obs-scenes.json`) → valem na hora.
- Links diretos: `#morgana:ajustes`, `#livebot:ajustes`, `#quirrel:ajustes`.

Pra adicionar um campo novo: acrescenta em `src/schema.js` com o formato exato que o bot lê
(ex.: `bool` com `on: '1'` ou `on: 'true'`).

> O painel só escuta em 127.0.0.1. Mesmo com bots públicos, **não exponhas o painel** na internet:
> ele liga/desliga processos e escreve tokens.

## Token da Twitch (LiveBot)

O card **Token da Twitch** mostra quantos dias faltam (pergunta ao `id.twitch.tv/oauth2/validate`
a cada hora e sempre que o token muda; o token só vai pra Twitch). Fica amarelo com ≤ 7 dias,
vermelho com ≤ 3 ou vencido — e o aviso aparece também na lista de bots. Em "como renovar" há
o link de autorização já com o teu Client ID.

## Contadores (LiveBot)

Card **Contadores**: `−` / `+` / `zerar` pra mortes, wins e hype. Os comandos do chat continuam iguais.

- LiveBot **ligado pelo painel** → a ordem vai pelo canal IPC do Node (sem porta de rede); vale na hora no chat e no OBS.
- LiveBot **desligado** → grava direto em `LiveBot/data/state.json`.
- LiveBot ligado **fora do painel** (terminal) → os botões não alcançam o bot; use o chat.

**No OBS**: Ajustes → Cenas do OBS → *Contadores na tela*. Escolha uma fonte de texto pra cada contador e o
formato (`{n}` = número, ex.: `💀 Mortes: {n}`). Atualiza ao conectar e a cada mudança (chat, painel, `!proximo`).
Fica em `obs-scenes.json` → `counters`.

## Overlay animado (fonte de navegador do OBS)

`http://127.0.0.1:7777/overlay?c=morte` — contador animado (rola o número, treme e solta faíscas a cada morte).
Monte o link em **LiveBot → Ajustes → Cenas do OBS → Overlay animado** (prévia ao vivo + "copiar link").

No OBS: **Fontes → + → Navegador** → cola o link → largura/altura sugeridas pelo painel. Fundo transparente.

Parâmetros: `c=morte,win,hype` · `tema=hallownest|pharloom` · `rotulo=0` · `jogo=1` · `dir=v` · `tam=1.5` · `r_morte=Quedas`.

Lê `LiveBot/data/state.json` → funciona com o LiveBot ligado pelo painel **ou** pelo terminal.
Só precisa do painel no ar (o serviço já sobe no login). Só entrega contadores e jogo — nada de logs nem `.env`.

## Token da Twitch que se renova sozinho

Card **Token da Twitch** → *ligar renovação automática* (uma vez só):
Client Secret do app → **abrir autorização** (logado no bot) → cola o endereço da página de erro → **conectar**.
O painel grava `TWITCH_OAUTH` + `TWITCH_REFRESH_TOKEN` (+ `TWITCH_CLIENT_SECRET`) e o LiveBot passa a renovar
sozinho (`LiveBot/src/twitch-auth.js`: valida a cada 20 min, renova com < 1h). Pra desligar: apague o
"Token de renovação" em Ajustes → Twitch → mais opções.

## Convite da Morgana

Card **Convite**: nome do app, em quantos servidores está, se é pública, se os acessos privilegiados estão
ligados, botão **copiar convite** (permissões que a Morgana usa) e o passo a passo pra deixar pública.

## Backup diário

`Painel/scripts/backup.js` — Morgana (SQLite consistente + quick_check), dados do LiveBot/Quirrel, painel e `.env`.
Timer `hallownest-backup.timer` (4h, `Persistent=true`) → `~/Backups/HallownestBots/AAAA-MM-DD_HHMM`, guarda 14.

```sh
systemctl --user start hallownest-backup     # backup agora
systemctl --user edit hallownest-backup      # HALLOWNEST_BACKUP_DIR=/caminho/do/hd · _KEEP · _ENV=0
```
O backup inclui os `.env` (tokens) — pastas 700 / ficheiros 600. Pra proteger contra perder o disco,
aponte `HALLOWNEST_BACKUP_DIR` pra um HD externo ou pasta sincronizada.
