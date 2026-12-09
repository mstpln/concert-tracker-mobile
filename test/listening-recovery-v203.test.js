'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const recovery = require('../listeningRecoveryV203.js');

const ARCHIVE = {
  path: 'listening/spotify-history/synthetic.json.gz',
  eventCount: 250403,
  firstListenedAt: '2009-01-16T16:51:18Z',
  lastListenedAt: '2026-07-29T15:47:57Z',
};

function withGlobals(values, run) {
  const prior = Object.fromEntries(Object.keys(values).map((key) => [key, { set: Object.prototype.hasOwnProperty.call(globalThis, key), value: globalThis[key] }]));
  return (async () => {
    try {
      Object.assign(globalThis, values);
      return await run();
    } finally {
      for (const [key, old] of Object.entries(prior)) {
        if (old.set) globalThis[key] = old.value;
        else delete globalThis[key];
      }
    }
  })();
}

function fixture({ connected = true, archive = ARCHIVE, fails = false, duplicates = 0 } = {}) {
  const called = [];
  let count = 250403 - duplicates;
  const vault = {
    readManifest: async () => ({ manifest: { archive } }),
    restoreFromCloudflare: async () => {
      called.push('archive');
      if (fails) throw Error('Corrupt historical backup');
      return { added: 250403 - duplicates, restored: 250403, skipped: duplicates };
    },
    restoreIncrementals: async ({ onProgress }) => {
      called.push('incrementals');
      onProgress(1, 1);
      count = 253097 - duplicates;
      return { added: 2694, verified: 1 };
    },
  };
  const history = {
    getMeta: async () => ({
      eventCount: count,
      firstListenedAt: '2009-01-16T16:51:18Z',
      lastListenedAt: '2026-11-19T19:04:19Z',
    }),
    mergeEvents: async () => { throw Error('Coordinator must only merge through validated vault functions'); },
    applyToApp: async () => { called.push('hydrate'); },
  };
  const brainz = {
    connection: () => connected ? { userName: 'qa-synthetic' } : null,
    syncNow: async (args) => {
      called.push('sync');
      assert.deepEqual(args, { full: true, fromAt: ARCHIVE.lastListenedAt });
      return { added: 10, checkedThroughAt: '2026-12-09T12:00:00Z' };
    },
  };
  return { called, vault, history, brainz };
}

test('restores base, verified increments, and full ListenBrainz coverage in order without replacing history', async () => {
  const item = fixture();
  await withGlobals({
    __LIVEVAULT_QA_SYNTHETIC_LISTENING__: false,
    LiveVaultListeningVault: item.vault,
    LiveVaultSpotifyHistory: item.history,
    LiveVaultListenBrainz: item.brainz,
  }, async () => {
    const progress = [];
    const result = await recovery.restoreAll({ onProgress: (message) => progress.push(message) });
    assert.deepEqual(item.called, ['archive', 'incrementals', 'hydrate', 'sync']);
    assert.equal(result.eventCount, 253097);
    assert.equal(result.archiveCount, 250403);
    assert.equal(result.backedUpChunks, 1);
    assert.equal(result.providerAdded, 10);
    assert.equal(result.warning, null);
    assert.ok(progress.some((text) => /checking/i.test(text)));
  });
});

test('valid same-second duplicates are accounted for without rejecting verified archive recovery', async () => {
  const item = fixture({ duplicates: 3 });
  await withGlobals({
    __LIVEVAULT_QA_SYNTHETIC_LISTENING__: false,
    LiveVaultListeningVault: item.vault,
    LiveVaultSpotifyHistory: item.history,
    LiveVaultListenBrainz: item.brainz,
  }, async () => {
    const result = await recovery.restoreAll();
    assert.equal(result.archiveCount, 250403);
    assert.equal(result.eventCount, 253094);
    assert.equal(result.warning, null);
  });
});

test('missing ListenBrainz connection reports incomplete recent coverage without deleting history', async () => {
  const item = fixture({ connected: false });
  await withGlobals({
    __LIVEVAULT_QA_SYNTHETIC_LISTENING__: false,
    LiveVaultListeningVault: item.vault,
    LiveVaultSpotifyHistory: item.history,
    LiveVaultListenBrainz: item.brainz,
  }, async () => {
    const result = await recovery.restoreAll();
    assert.deepEqual(item.called, ['archive', 'incrementals', 'hydrate']);
    assert.match(result.warning, /Connect ListenBrainz/);
  });
});

test('invalid archive metadata fails before recovery changes local listens', async () => {
  const item = fixture({ archive: { path:'synthetic', eventCount: 0 } });
  await withGlobals({
    __LIVEVAULT_QA_SYNTHETIC_LISTENING__: false,
    LiveVaultListeningVault: item.vault,
    LiveVaultSpotifyHistory: item.history,
    LiveVaultListenBrainz: item.brainz,
  }, async () => {
    await assert.rejects(() => recovery.restoreAll(), /valid historical listening archive/);
    assert.deepEqual(item.called, []);
  });
});

test('archive verification failure prevents newer download or provider sync', async () => {
  const item = fixture({ fails: true });
  await withGlobals({
    __LIVEVAULT_QA_SYNTHETIC_LISTENING__: false,
    LiveVaultListeningVault: item.vault,
    LiveVaultSpotifyHistory: item.history,
    LiveVaultListenBrainz: item.brainz,
  }, async () => {
    await assert.rejects(() => recovery.restoreAll(), /Corrupt historical backup/);
    assert.deepEqual(item.called, ['archive']);
  });
});

test('QA guard refuses production restore actions even if services exist', async () => {
  const item = fixture();
  await withGlobals({
    __LIVEVAULT_QA_SYNTHETIC_LISTENING__: true,
    LiveVaultListeningVault: item.vault,
    LiveVaultSpotifyHistory: item.history,
    LiveVaultListenBrainz: item.brainz,
  }, async () => {
    await assert.rejects(() => recovery.restoreAll(), /disabled in synthetic QA/);
    assert.deepEqual(item.called, []);
  });
});
