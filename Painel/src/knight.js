/**
 * Validação do que o painel grava pro Knight (LiveBot).
 */

const knightCatalog = require('../../LiveBot/src/catalog');

/** Comandos próprios do Knight (data/commands.json) vindos do painel → validados. */
function cleanKnightCustom(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('comandos inválidos');
  const entries = Object.entries(input);
  if (entries.length > 100) throw new Error('máximo 100 comandos próprios');
  const NAME = /^[a-z0-9à-ú_+-]{1,32}$/;
  const taken = new Set(knightCatalog.CATALOG.flatMap((c) => [c.name, ...c.aliases]));
  const seen = new Set();
  const out = {};
  for (const [rawName, def] of entries) {
    const name = String(rawName).trim().toLowerCase().replace(/^!/, '');
    const aliases = [...new Set((Array.isArray(def?.aliases) ? def.aliases : []).map((a) => String(a).trim().toLowerCase().replace(/^!/, '')).filter(Boolean))];
    for (const n of [name, ...aliases]) {
      if (!NAME.test(n)) throw new Error(`nome inválido: "!${n}"`);
      if (taken.has(n)) throw new Error(`"!${n}" já é um comando do Knight`);
      if (seen.has(n)) throw new Error(`"!${n}" repetido`);
      seen.add(n);
    }
    const response = String(def?.response || '').replace(/[\r\n]+/g, ' ').trim();
    if (!response) throw new Error(`!${name}: resposta vazia`);
    if (response.length > 450) throw new Error(`!${name}: resposta com mais de 450 caracteres`);
    out[name] = { aliases, response, ...(def.vip ? { vip: true } : {}), ...(def.mod ? { mod: true } : {}) };
  }
  return out;
}

module.exports = { cleanKnightCustom };
