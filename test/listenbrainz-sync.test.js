'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const listenbrainz = require('../listenbrainzSync.js');
const historyV2 = require('../listeningHistoryV2.js');
const incremental = require('../listeningIncrementalVault.js');

test('normalizes ListenBrainz listens without inventing missing duration', () => {
  const event = listenbrainz.normalizeListen({
    listened_at: 1785751200,
    recording_msid: '11111111-2222-4333-8444-555555555555',
    track_metadata: {
      artist_name: 'Synthetic Artist',
      track_name: 'Synthetic Track',
      release_name: 'Synthetic Album',
      additional_info: {
        recording_mbid: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
        artist_mbids: ['12345678-1234-4123-8123-123456789abc'],
      },
    },
  });
  assert.equal(event.source, 'listenbrainz');
  assert.equal(event.listenedDurationMs, null);
  assert.equal(event.spotifyTrackId, null);
  assert.match(event.stableListenId, /^listenbrainz:/);
  assert.equal(event.musicbrainzArtistIds.length, 1);
});

test('provider-neutral sanitizer preserves Spotify rules and accepts ListenBrainz identity', () => {
  const listen = historyV2.sanitizeEvent({
    stableListenId: 'listenbrainz:1:test',
    listenedAt: '2026-08-03T08:00:00Z',
    listenedDurationMs: null,
    artistCreditName: 'Synthetic Artist',
    recordingTitle: 'Synthetic Track',
    source: 'listenbrainz',
    musicbrainzRecordingId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
  });
  assert.equal(listen.source, 'listenbrainz');
  assert.equal(listen.listenedDurationMs, null);
  assert.equal(listen.musicbrainzRecordingId, 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');

  assert.equal(historyV2.sanitizeEvent({
    stableListenId: 'spotify:invalid', listenedAt: '2026-08-03T08:00:00Z',
    listenedDurationMs: 10000, artistCreditName: 'Artist', recordingTitle: 'Track',
    spotifyTrackId: 'track', source: 'spotify_import',
  }), null);
});

test('fetches only newer listens and uses bounded paging', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return {
      ok: true,
      status: 200,
      json: async () => ({ payload: { listens: [{
        listened_at: 1785751201,
        recording_msid: '11111111-2222-4333-8444-555555555555',
        track_metadata: { artist_name: 'Synthetic Artist', track_name: 'Synthetic Track', additional_info: { duration_ms: 180000 } },
      }] } }),
    };
  };
  const events = await listenbrainz.fetchNewListens({
    userName: 'synthetic-user', token: 'synthetic-token', afterMs: 1785751200000, fetchImpl,
  });
  assert.equal(events.length, 1);
  assert.equal(events[0].listenedDurationMs, 180000);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /count=1000/);
  assert.match(calls[0], /min_ts=1785751200/);
});


test('historical catch-up pages backward without combining forbidden min_ts and max_ts', async () => {
  const calls = [];
  const first = Array.from({ length: 1000 }, (_, index) => 1785751500 - index);
  const returned = [first, [first.at(-1), first.at(-1) - 1, first.at(-1) - 2]];
  const fetchImpl = async (url) => {
    const current = new URL(url);
    calls.push(current);
    const seconds = returned.shift() || [];
    return {
      ok: true, status: 200,
      json: async () => ({
        payload: { listens: seconds.map((listened_at) => ({
          listened_at,
          track_metadata: { artist_name: 'Synthetic Artist', track_name: 'Synthetic Track' },
        })) },
      }),
    };
  };
  const events = await listenbrainz.fetchNewListens({
    userName: 'synthetic-user', token: 'synthetic-token',
    afterMs: (first.at(-1) - 10) * 1000, fetchImpl,
  });
  assert.equal(events.length, 1002);
  assert.equal(calls.length, 2);
  assert.ok(calls[0].searchParams.has('min_ts'));
  assert.ok(!calls[0].searchParams.has('max_ts'));
  assert.ok(calls[1].searchParams.has('max_ts'));
  assert.ok(!calls[1].searchParams.has('min_ts'));
  assert.equal(calls[1].searchParams.get('max_ts'), String(first.at(-1) + 1));
});

test('historical catch-up rejects an unpageable same-second boundary rather than silently losing listens', async () => {
  const raw = Array.from({ length: 1000 }, (_, index) => ({
    listened_at: 1785751500,
    track_metadata: { artist_name: 'Synthetic Artist', track_name: 'Synthetic Track ' + index },
  }));
  const fetchImpl = async () => ({
    ok: true, status: 200,
    json: async () => ({ payload: { listens: raw } }),
  });
  await assert.rejects(() => listenbrainz.fetchNewListens({
    userName: 'synthetic-user', token: 'synthetic-token',
    afterMs: 1785750000000, fetchImpl,
  }), /could not safely pass/);
});

test('malformed provider history fails closed instead of reporting an empty successful sync', async () => {
  await assert.rejects(() => listenbrainz.fetchNewListens({
    userName: 'synthetic-user', token: 'synthetic-token', afterMs: 1785750000000,
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ payload: {} }) }),
  }), /invalid listening response/);
});

test('ListenBrainz auto-sync due gate keeps the existing six-hour boundary', () => {
  const lastSync = Date.parse('2026-08-12T00:00:00.000Z');
  const saved = new Date(lastSync).toISOString();
  assert.equal(listenbrainz.isAutoSyncDue(saved, lastSync + listenbrainz.AUTO_SYNC_INTERVAL_MS - 1), false);
  assert.equal(listenbrainz.isAutoSyncDue(saved, lastSync + listenbrainz.AUTO_SYNC_INTERVAL_MS), true);
});

test('ListenBrainz auto sync does no work while fresh and runs once when due', async () => {
  const previousStorage = globalThis.localStorage;
  const previousQa = globalThis.__LIVEVAULT_QA_SYNTHETIC_LISTENING__;
  const lastSync = Date.parse('2026-08-12T00:00:00.000Z');
  let stored = JSON.stringify({
    token: 'synthetic-token',
    userName: 'synthetic-user',
    lastSyncAt: new Date(lastSync).toISOString(),
  });
  globalThis.localStorage = {
    getItem: () => stored,
    setItem: (_key, value) => { stored = value; },
  };
  delete globalThis.__LIVEVAULT_QA_SYNTHETIC_LISTENING__;
  let calls = 0;
  try {
    assert.equal(await listenbrainz.autoSyncIfDue({
      nowMs: lastSync + listenbrainz.AUTO_SYNC_INTERVAL_MS - 1,
      sync: async () => { calls += 1; },
    }), false);
    assert.equal(calls, 0);
    assert.equal(await listenbrainz.autoSyncIfDue({
      nowMs: lastSync + listenbrainz.AUTO_SYNC_INTERVAL_MS,
      sync: async () => { calls += 1; },
    }), true);
    assert.equal(calls, 1);
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
    if (previousQa === undefined) delete globalThis.__LIVEVAULT_QA_SYNTHETIC_LISTENING__;
    else globalThis.__LIVEVAULT_QA_SYNTHETIC_LISTENING__ = previousQa;
  }
});

test('foreground resume rechecks ListenBrainz only after the document becomes visible', async () => {
  const previousDocument = globalThis.document;
  const listeners = new Map();
  const document = {
    visibilityState: 'hidden',
    addEventListener(type, listener) { listeners.set(type, listener); },
  };
  globalThis.document = document;
  let checks = 0;
  try {
    assert.equal(listenbrainz.observeForegroundSync(async () => { checks += 1; }), true);
    const listener = listeners.get('visibilitychange');
    assert.equal(typeof listener, 'function');

    listener();
    await Promise.resolve();
    assert.equal(checks, 0);

    document.visibilityState = 'visible';
    listener();
    await Promise.resolve();
    assert.equal(checks, 1);

    assert.equal(listenbrainz.observeForegroundSync(async () => { checks += 1; }), false);
    assert.equal(listeners.size, 1);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }

  const source = fs.readFileSync('listenbrainzSync.js', 'utf8');
  assert.match(source, /observeForegroundSync\(\);/);
});

test('builds deterministic month-scoped incremental payloads', () => {
  globalThis.LiveVaultSpotifyHistory = { sanitizeEvent: historyV2.sanitizeEvent };
  const payload = incremental.buildPayload('2026-08', [{
    stableListenId: 'listenbrainz:1:test', listenedAt: '2026-08-03T08:00:00Z',
    listenedDurationMs: 180000, artistCreditName: 'Synthetic Artist', recordingTitle: 'Synthetic Track',
    source: 'listenbrainz',
  }]);
  assert.equal(payload.kind, 'livevault-listening-incremental');
  assert.equal(payload.month, '2026-08');
  assert.equal(payload.summary.eventCount, 1);
});

test('excludes Spotify overlap before creating a durable incremental chunk', () => {
  globalThis.LiveVaultSpotifyHistory = { sanitizeEvent: historyV2.sanitizeEvent };
  const existing = [{
    stableListenId: 'spotify:1', listenedAt: '2026-08-03T08:00:00Z',
    listenedDurationMs: 180000, artistCreditName: 'Synthetic Artist', recordingTitle: 'Synthetic Track',
    spotifyTrackId: 'spotify-track', source: 'spotify_import',
  }];
  const incoming = [
    {
      stableListenId: 'listenbrainz:overlap', listenedAt: '2026-08-03T08:00:00Z',
      listenedDurationMs: 180000, artistCreditName: 'Synthetic Artist', recordingTitle: 'Synthetic Track',
      source: 'listenbrainz',
    },
    {
      stableListenId: 'listenbrainz:new', listenedAt: '2026-08-03T08:04:00Z',
      listenedDurationMs: 180000, artistCreditName: 'Synthetic Artist', recordingTitle: 'Another Track',
      source: 'listenbrainz',
    },
  ];
  const accepted = incremental.filterNewEvents(incoming, existing);
  assert.deepEqual(accepted.map((event) => event.stableListenId), ['listenbrainz:new']);
});

test('worker exposes only explicit bounded ListenBrainz object paths', () => {
  const worker = fs.readFileSync('worker.js', 'utf8');
  assert.match(worker, /LISTENBRAINZ_ARCHIVE_PATTERN/);
  assert.match(worker, /listening\\\/listenbrainz/);
  assert.match(worker, /incrementals\.length>10000/);
  assert.match(worker, /maintenanceListeningAllowed/);
  assert.match(worker, /role==='data-maintenance'/);
  assert.doesNotMatch(worker, /listenbrainz\/\.\*/);
});

test('synthetic QA keeps listening modules available while guarding private history integrations', () => {
  const build = fs.readFileSync('scripts/build-qa.js', 'utf8');
  for (const file of ['listeningHistoryV2.js', 'listeningIncrementalVault.js', 'listenbrainzSync.js']) {
    assert.match(fs.readFileSync('index.html', 'utf8'), new RegExp(`<script src="${file.replace('.', '\\.')}"></script>`));
  }
  assert.doesNotMatch(build, /replace\('<script src="listeningHistoryV2\.js"/);
  assert.match(fs.readFileSync('qa/qa-bootstrap.js', 'utf8'), /indexedDB\.open =/);
});

test('incremental restore waits until the base Spotify archive bootstrap has run', () => {
  const source = fs.readFileSync('listeningIncrementalVault.js', 'utf8');
  assert.match(source, /setTimeout\?\.\(async \(\) =>/);
  assert.match(source, /2500/);
});
