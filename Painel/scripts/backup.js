#!/usr/bin/env node
/**
 * Backup dos dados dos 3 bots + painel.
 *
 *   node Painel/scripts/backup.js
 *
 * Vai para  $HALLOWNEST_BACKUP_DIR  (padrão: ~/Backups/HallownestBots)/AAAA-MM-DD_HHMM/
 *   Morgana/morgana.db      cópia consistente (API de backup do SQLite — pode rodar com o bot ligado)
 *   LiveBot/data/…          estado da live, comandos, alertas, cenas do OBS
 *   Quirrel/data/…          memória, diário, exportações
 *   Painel/painel.json      preferências do painel
 *   <bot>/.env               configs com tokens (desliga com HALLOWNEST_BACKUP_ENV=0)
 *
 * Mantém os últimos $HALLOWNEST_BACKUP_KEEP (padrão 14). Pastas 700, ficheiros 600.
 * Pra proteger contra perder o disco: aponte HALLOWNEST_BACKUP_DIR pra um pendrive/HD
 * externo ou pra uma pasta sincronizada com a nuvem.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..', '..');
const DEST_ROOT = process.env.HALLOWNEST_BACKUP_DIR || path.join(os.homedir(), 'Backups', 'HallownestBots');
const KEEP = Math.max(1, Number(process.env.HALLOWNEST_BACKUP_KEEP) || 14);
const WITH_ENV = process.env.HALLOWNEST_BACKUP_ENV !== '0';

const pad = (n) => String(n).padStart(2, '0');
const d = new Date();
const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
const dest = path.join(DEST_ROOT, stamp);

const manifest = [];
let failed = 0;

function mkdir(p) {
  fs.mkdirSync(p, { recursive: true, mode: 0o700 });
}

function copyFile(src, rel) {
  if (!fs.existsSync(src)) return;
  const to = path.join(dest, rel);
  mkdir(path.dirname(to));
  fs.copyFileSync(src, to);
  fs.chmodSync(to, 0o600);
  manifest.push(`${rel}  ${fs.statSync(to).size} B`);
}

/** copia uma pasta, pulando subpastas de backup e ficheiros temporários */
function copyDir(src, rel, skip = []) {
  if (!fs.existsSync(src)) return;
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (skip.includes(ent.name) || ent.name.endsWith('.tmp') || ent.name === '.gitkeep') continue;
    const s = path.join(src, ent.name);
    if (ent.isDirectory()) copyDir(s, path.join(rel, ent.name), skip);
    else if (ent.isFile()) copyFile(s, path.join(rel, ent.name));
  }
}

async function backupSqlite() {
  const db = path.join(ROOT, 'Morgana', 'data', 'morgana.db');
  if (!fs.existsSync(db)) return;
  const to = path.join(dest, 'Morgana', 'morgana.db');
  mkdir(path.dirname(to));
  const Database = createRequire(path.join(ROOT, 'Morgana', 'package.json'))('better-sqlite3');
  const src = new Database(db, { readonly: true, fileMustExist: true });
  try {
    await src.backup(to);
  } finally {
    src.close();
  }
  fs.chmodSync(to, 0o600);
  // confere que a cópia abre e responde
  const check = new Database(to, { readonly: true });
  const ok = check.pragma('quick_check', { simple: true });
  check.close();
  if (ok !== 'ok') throw new Error(`cópia do SQLite falhou no quick_check: ${ok}`);
  manifest.push(`Morgana/morgana.db  ${fs.statSync(to).size} B  (quick_check ok)`);
}

function rotate() {
  const dirs = fs
    .readdirSync(DEST_ROOT, { withFileTypes: true })
    .filter((e) => e.isDirectory() && /^\d{4}-\d{2}-\d{2}_\d{4}$/.test(e.name))
    .map((e) => e.name)
    .sort();
  const old = dirs.slice(0, Math.max(0, dirs.length - KEEP));
  for (const name of old) fs.rmSync(path.join(DEST_ROOT, name), { recursive: true, force: true });
  return old.length;
}

(async () => {
  mkdir(DEST_ROOT);
  fs.chmodSync(DEST_ROOT, 0o700);
  if (fs.existsSync(dest)) {
    console.log(`Já existe ${dest} (backup deste minuto) — nada a fazer.`);
    return;
  }
  mkdir(dest);

  const steps = [
    ['Morgana (SQLite)', backupSqlite],
    ['LiveBot', () => copyDir(path.join(ROOT, 'LiveBot', 'data'), 'LiveBot/data', ['backups'])],
    ['Quirrel', () => copyDir(path.join(ROOT, 'Quirrel', 'data'), 'Quirrel/data')],
    ['Painel', () => copyFile(path.join(ROOT, 'Painel', 'data', 'painel.json'), 'Painel/painel.json')],
    [
      '.env',
      () => {
        if (!WITH_ENV) return;
        for (const b of ['Morgana', 'LiveBot', 'Quirrel']) copyFile(path.join(ROOT, b, '.env'), `${b}/.env`);
      }
    ]
  ];
  for (const [name, fn] of steps) {
    try {
      await fn();
    } catch (err) {
      failed += 1;
      manifest.push(`ERRO em ${name}: ${err.message}`);
      console.error(`✗ ${name}: ${err.message}`);
    }
  }

  fs.writeFileSync(
    path.join(dest, 'MANIFEST.txt'),
    `Backup Hallownest Bots — ${d.toLocaleString('pt-BR')}\n${WITH_ENV ? 'Inclui .env (tokens!) — guarde com cuidado.\n' : 'Sem .env.\n'}\n${manifest.join('\n')}\n`,
    { mode: 0o600 }
  );
  const removed = rotate();
  console.log(`✓ Backup em ${dest} (${manifest.length} itens${removed ? `, ${removed} antigo(s) apagado(s)` : ''})`);
  if (failed) process.exitCode = 1;
})().catch((err) => {
  console.error(`✗ backup: ${err.message}`);
  process.exit(1);
});
