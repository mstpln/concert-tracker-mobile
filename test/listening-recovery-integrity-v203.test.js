'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash, webcrypto } = require('node:crypto');
const { gzipSync } = require('node:zlib');

const vault = require('../listeningVault.js');
const incrementals = require('../listeningIncrementalVault.js');
const historyV2 = require('../listeningHistoryV2.js');
const spotifyImport = require('../spotifyHistoryImport.js');

function syntheticEvent(id, date, source = 'listenbrainz') {
  return {
    stableListenId: source + ':' + id, listenedAt: date,
    artistCreditName: 'Synthetic Artist', recordingTitle: 'Track ' + id,
    source, listenedDurationMs: source === 'spotify_import' ? 120000 : null,
    spotifyTrackId: source === 'spotify_import' ? 'synthetic-track-' + id : null,
  };
}

function encoded(payload) {
  const text = JSON.stringify(payload);
  const sha256 = createHash('sha256').update(text).digest('hex');
  return { sha256, compressed: gzipSync(text) };
}

async function fixtures({ corruptSecond = false } = {}, run) {
  const archiveEvents = [syntheticEvent('old', '2026-07-29T15:47:57Z', 'spotify_import')];
  const archivePayload = {
    kind: 'livevault-listening-history', schemaVersion: 1,
    summary: { eventCount: 1 }, events: archiveEvents,
  };
  const old = encoded(archivePayload);
  const oldPath = 'listening/spotify-history/' + old.sha256 + '.json.gz';
  const recent = [
    syntheticEvent('a', '2026-07-30T09:00:00Z'),
    syntheticEvent('b', '2026-08-03T10:00:00Z'),
  ];
  const chunkData = recent.map((event) => {
    const month = event.listenedAt.slice(0, 7);
    const payload = {
      kind: 'livevault-listening-incremental', schemaVersion: 1,
      source: 'listenbrainz', month, events: [event],
    };
    const blob = encoded(payload);
    const path = 'listening/listenbrainz/' + month + '/' + blob.sha256 + '.json.gz';
    return {
      path, bytes: blob.compressed,
      entry: { source: 'listenbrainz', month, path, sha256: blob.sha256, eventCount: 1 },
    };
  });
  const manifest = {
    kind: 'livevault-listening-vault', schemaVersion: 1,
    archive: {
      path: oldPath, sha256: old.sha256, eventCount: 1,
      firstListenedAt: archiveEvents[0].listenedAt,
      lastListenedAt: archiveEvents[0].listenedAt,
    },
    incrementals: chunkData.map(({ entry }) => entry),
  };
  const sources = new Map([
    ['listening/manifest.json', { text: JSON.stringify(manifest) }],
    [oldPath, { bytes: old.compressed }],
    ...chunkData.map((item, index) => [
      item.path, { bytes: corruptSecond && index === 1 ? gzipSync('tampered') : item.bytes },
    ]),
  ]);
  const keys = ['fetch','rsGetConnection','crypto','DecompressionStream','LiveVaultSpotifyHistory'];
  const originals = Object.fromEntries(keys.map((key) => [key, { set: Object.prototype.hasOwnProperty.call(globalThis, key), value: globalThis[key] }]));
  const calls = [];
  let hydrate = 0;
  let replaced = false;
  globalThis.rsGetConnection = () => ({ endpoint: 'https://qa-listening.invalid', token:'synthetic-not-a-token' });
  globalThis.crypto = webcrypto;
  globalThis.DecompressionStream = globalThis.DecompressionStream || DecompressionStream;
  globalThis.fetch = async (url) => {
    const path = new URL(url).pathname.slice(1);
    const object = sources.get(path);
    if (!object) return new Response('Not found', { status: 404 });
    return new Response(object.text || object.bytes, { status: 200 });
  };
  globalThis.LiveVaultSpotifyHistory = {
    sanitizeEvent: historyV2.sanitizeEvent,
    validatePayload: spotifyImport.validatePayload,
    mergeEvents: async (events) => {
      calls.push(events);
      return { added: events.length, skipped: 0 };
    },
    replaceEvents: async () => { replaced = true; throw Error('Must not replace user history'); },
    applyToApp: async () => { hydrate += 1; },
  };
  try { return await run({ calls, archiveEvents, recent, manifest, hydrateCount: () => hydrate, wasReplaced: () => replaced }); }
  finally {
    for (const [key, original] of Object.entries(originals)) {
      if (original.set) globalThis[key] = original.value;
      else delete globalThis[key];
    }
  }
}

test('verified base recovery merges instead of clearing newer phone history', async () => {
  await fixtures({}, async (state) => {
    const restored = await vault.restoreFromCloudflare();
    assert.equal(restored.restored, 1);
    assert.equal(restored.added, 1);
    assert.equal(state.calls.length, 1);
    assert.equal(state.calls[0][0].stableListenId, 'spotify_import:old');
    assert.equal(state.wasReplaced(), false);
    assert.equal(state.hydrateCount(), 1);
  });
});

test('verified incrementals are merged in one batch, never once per chunk', async () => {
  await fixtures({}, async (state) => {
    const percentages = [];
    const result = await incrementals.restoreIncrementals({
      onProgress: (done, total) => percentages.push([done, total]),
    });
    assert.equal(result.verified, 2);
    assert.equal(result.added, 2);
    assert.deepEqual(percentages, [[1,2], [2,2]]);
    assert.equal(state.calls.length, 1);
    assert.deepEqual(state.calls[0].map((e) => e.stableListenId), ['listenbrainz:a', 'listenbrainz:b']);
    assert.equal(state.wasReplaced(), false);
  });
});

test('corrupt second incremental is rejected before any local history write', async () => {
  await fixtures({ corruptSecond: true }, async (state) => {
    await assert.rejects(() => incrementals.restoreIncrementals(), /integrity check/);
    assert.equal(state.calls.length, 0);
    assert.equal(state.wasReplaced(), false);
  });
});
