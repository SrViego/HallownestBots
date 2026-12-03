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

## Começar

```bash
cd Painel && npm start          # → http://127.0.0.1:7777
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

Testes: `npm test` em `Morgana/`, `LiveBot/` e `Painel/` · lint: `npm run lint` em cada pasta.

🕯️
