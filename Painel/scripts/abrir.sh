#!/usr/bin/env bash
# Abre o Painel Hallownest no navegador; liga o serviço se ainda não estiver no ar.
PORT="${PAINEL_PORT:-7777}"
URL="http://127.0.0.1:${PORT}/${1:+#$1}"
up() { curl -fs -o /dev/null --max-time 1 "http://127.0.0.1:${PORT}/api/bots"; }
if ! up; then
  systemctl --user start hallownest-painel.service 2>/dev/null || true
  for _ in $(seq 1 20); do up && break; sleep 0.25; done
fi
if ! up; then
  notify-send -i dialog-error "Painel Hallownest" "Não subiu — veja: journalctl --user -u hallownest-painel" 2>/dev/null || true
  exit 1
fi
exec xdg-open "$URL"
