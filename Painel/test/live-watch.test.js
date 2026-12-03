const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'));
process.env.PAINEL_LIVE_ENV = path.join(dir, '.env');
process.env.PAINEL_LIVE_FILE = path.join(dir, 'live.json');
fs.writeFileSync(process.env.PAINEL_LIVE_ENV, 'TWITCH_CHANNEL=#SrViego\nTWITCH_CLIENT_ID=abc\nTWITCH_OAUTH=oauth:tok\n');
const lw = require('../src/live-watch');

const reply = (data, status = 200) => async (url, opts) => {
  assert.match(url, /user_login=srviego$/);
  assert.equal(opts.headers.Authorization, 'Bearer tok');
  return { status, ok: status < 400, json: async () => ({ data }) };
};
const live = (id) => [{ id, type: 'live', user_login: 'srviego', user_name: 'SrViego', title: 'T', game_name: 'HK', started_at: '2026-12-02T20:00:00Z', thumbnail_url: 'https://static-cdn.jtvnw.net/x' }];

test('avisa uma vez por live, não repete, avisa de novo na próxima', async () => {
  const calls = [];
  const onLiveStart = async (s) => (calls.push(s.id), 'ok');
  await lw.check({ onLiveStart, fetchImpl: reply([]) });
  assert.equal(lw.status().live, false);
  await lw.check({ onLiveStart, fetchImpl: reply(live('1')) });
  await lw.check({ onLiveStart, fetchImpl: reply(live('1')) });
  assert.deepEqual(calls, ['1'], 'mesma live: só uma vez');
  // painel reiniciado no meio da live: o estado vem do ficheiro
  lw._set(JSON.parse(fs.readFileSync(process.env.PAINEL_LIVE_FILE, 'utf8')));
  await lw.check({ onLiveStart, fetchImpl: reply(live('1')) });
  assert.deepEqual(calls, ['1'], 'reinício não repete');
  await lw.check({ onLiveStart, fetchImpl: reply([]) });
  await lw.check({ onLiveStart, fetchImpl: reply(live('2')) });
  assert.deepEqual(calls, ['1', '2']);
  assert.equal(lw.status().game, 'HK');
});

test('token vencido vira erro legível', async () => {
  await lw.check({ fetchImpl: reply([], 401) });
  assert.match(lw.status().error, /token/);
});
