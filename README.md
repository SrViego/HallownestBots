# 🕯️ Hallownest Bots

Três bots e um painel web para controlar todos eles.

| Pasta | Nome | Repo | O que faz |
|-------|------|------|-----------|
| [Morgana](./Morgana) | **Hornet** | [SrViego/Bot](https://github.com/SrViego/Bot) | Discord — economia, padaria, Pokémon, moderação, cargos por reação, sorteios, aviso de live |
| [LiveBot](./LiveBot) | **Knight** | [SrViego/LiveBot](https://github.com/SrViego/LiveBot) | Chat da **Twitch** — multi-jogo, contadores, pedidos, OBS, moderação automática |
| [Quirrel](./Quirrel) | **Quirrel** | [SrViego/Quirrel](https://github.com/SrViego/Quirrel) | Companhia **local** no terminal — notas, diário, humor, foco, lembretes |
| [Painel](./Painel) | — | (este repo) | **Interface web** — liga/desliga, configura e acompanha os três |

> Os nomes (Hornet, Knight…) são só o que aparece pros outros — mudam no painel em **Ajustes → Nome do bot**.
> As pastas mantêm os nomes antigos pra não quebrar banco de dados, backups e Docker.

## Clonar

```bash
git clone --recurse-submodules https://github.com/SrViego/HallownestBots.git
cd HallownestBots
```

Se já clonou sem os submodules: `git submodule update --init --recursive`

Para trazer a `main` mais recente de cada bot para os submódulos:

```bash
git submodule update --remote --merge
git add Morgana LiveBot Quirrel
git commit -m "chore: atualiza submódulos"
```

## Começar

```bash
cd Painel && npm start          # → http://127.0.0.1:7777
```

O Painel não tem dependências de produção (só Node **>= 20**), então não precisa de `npm install` para rodar.
Para desenvolver os bots no NixOS, cada um tem um `flake.nix` portável (`github:NixOS/nixpkgs/nixos-unstable`):

```bash
cd Morgana && nix develop && npm ci    # Hornet: Node >= 22.14 (better-sqlite3)
cd LiveBot && nix develop && npm ci    # Knight: Node >= 20
cd Quirrel && nix develop && npm ci    # Quirrel: Node >= 20
```

Tudo o resto — tokens, canais, comandos, moderação — dá pra fazer pelo painel.
Cada bot tem o seu `.env` (nunca vai pro git; o painel cria a partir do `.env.example`).

## Como as peças conversam

```
            Twitch ◄──── Knight (chat, moderação)
               ▲               ▲  IPC (contadores, pedidos)
   live?  ─────┤               │
               │          ┌────┴─────────────┐   127.0.0.1:7790 (senha)   ┌──────────┐
               └──────────┤      Painel      ├───────────────────────────►│  Hornet  │──► Discord
                          │  127.0.0.1:7777  │                            │ (Docker) │
          navegador ─────►│  Tailscale :7777 │                            └──────────┘
          OBS (rede) ────►│  overlay  :7778  │  ← só leitura: contadores e pedidos
                          └──────────────────┘
```

- O **painel** fica sempre ligado (serviço do usuário). Ele percebe quando a live começa e avisa a Hornet
  no Discord + zera o que o Knight pediu — os bots podem estar desligados quando não estão em uso.
- O **Knight** não depende da Hornet; o aviso de live só é pulado se ela estiver desligada.
- **Backup** diário às 4h (banco da Hornet, dados do Knight/Quirrel, `.env`) → `~/Backups` + Proton Drive.

## Estrutura

```
HallownestBots/
  Morgana/   → submodule → SrViego/Bot       (Hornet)
  LiveBot/   → submodule → SrViego/LiveBot   (Knight)
  Quirrel/   → submodule → SrViego/Quirrel
  Painel/    → painel web (este repo)
```

## Os bots

- **Hornet** (`Morgana/`, repo `SrViego/Bot`): bot de Discord. Economia, XP/perfil, padaria, Pokémon,
  moderação e moderação automática, tickets, cargos automáticos/por reação/por nível, sorteios, registro de
  eventos e aviso de live. Dados em **SQLite** (`data/morgana.db`), com migração automática do `database.json`
  antigo e backups online. Precisa de Node **>= 22.14**. Tem uma **API interna** em `127.0.0.1:7790`,
  protegida por `PANEL_API_TOKEN`, usada pelo painel para configurar cada servidor. A música (Lavalink) foi removida.
- **Knight** (`LiveBot/`, repo `SrViego/LiveBot`): bot de chat da **Twitch** com integração **OBS**.
  Multi-jogo, contadores, pedidos, metas, polls/palpites, agradecimentos (inclui webhook LivePix com segredo),
  moderação automática, mensagens automáticas e token da Twitch que se renova sozinho.
- **Quirrel** (`Quirrel/`): companheiro **local** no terminal (e pelo navegador, no painel). Notas, diário,
  humor (inclusive da semana), foco, lembretes e lore de Hallownest. Conversa local ou via xAI se houver chave.
- **Painel** (`Painel/`): interface web dos três. Detalhes em [Painel/README.md](./Painel/README.md).
  - `127.0.0.1:7777`: painel completo, só neste PC.
  - `<tailscale>:7777`: painel completo, só nos teus aparelhos no Tailscale.
  - `0.0.0.0:7778`: overlays do OBS, **só leitura** (contadores e pedidos), na rede de casa / Tailscale.
  - Node **>= 20**, sem dependências de produção.

## Testes, lint e CI

| Pasta | Testes | Lint | Sintaxe |
|-------|--------|------|---------|
| `Morgana/` | `npm test` | `npm run lint` | `node --check` (no CI) |
| `LiveBot/` | `npm test` | `npm run lint` | `npm run check` |
| `Quirrel/` | — | `npm run lint` | `npm run check` |
| `Painel/` | `npm test` | `npm run lint` | `npm run check` |

**CI** (GitHub Actions): cada repo de bot tem o seu workflow. Este repo tem `.github/workflows/ci.yml`,
que roda em push na `main` e em pull requests: baixa os submódulos e, em `Painel/`, roda
`npm ci` → `npm run lint` → `npm run check` → `npm test` (Node 22).
Os submódulos são necessários porque os testes do Painel usam o catálogo de comandos do `LiveBot`.

🕯️
