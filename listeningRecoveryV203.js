'use strict';

(function attachListeningRecoveryV203(root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LiveVaultListeningRecoveryV203 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, (root) => {
  let recoveryPromise = null;

  function progress(callback, message) {
    if (typeof callback === 'function') callback(message);
  }

  async function restoreAll({ onProgress } = {}) {
    if (recoveryPromise) return recoveryPromise;
    recoveryPromise = (async () => {
      if (root.__LIVEVAULT_QA_SYNTHETIC_LISTENING__ === true) {
        throw new Error('Production listening recovery is disabled in synthetic QA.');
      }
      const vault = root.LiveVaultListeningVault;
      const history = root.LiveVaultSpotifyHistory;
      if (!vault?.readManifest || !vault?.restoreFromCloudflare || !vault?.restoreIncrementals
          || !history?.mergeEvents || !history?.getMeta) {
        throw new Error('Listening recovery is not available in this app version.');
      }

      progress(onProgress, 'Checking the Cloudflare listening archive…');
      const { manifest } = await vault.readManifest();
      const archive = manifest?.archive;
      if (!archive?.path || !Number.isSafeInteger(archive.eventCount) || archive.eventCount <= 0) {
        throw new Error('A valid historical listening archive is missing from Cloudflare.');
      }

      progress(onProgress, 'Verifying and merging historical Spotify listens…');
      const base = await vault.restoreFromCloudflare();
      progress(onProgress, 'Verifying and merging newer Cloudflare listens…');
      const incrementals = await vault.restoreIncrementals({
        onProgress: (done, total) => progress(onProgress, 'Checking listening backups (' + done + ' of ' + total + ')…'),
      });

      // A Spotify archive can contain same-second identical plays. Those may
      // legitimately deduplicate against each other or the existing device.
      // Check every verified source event was processed, not that the stored
      // unique count equals the pre-deduplication archive size.
      if (base.restored !== archive.eventCount || base.added + base.skipped !== archive.eventCount) {
        throw new Error('Not every verified historical listen was processed.');
      }
      let meta = await history.getMeta();
      if (!meta || meta.eventCount < 1 || !Number.isFinite(Date.parse(meta.firstListenedAt || ''))
          || Date.parse(meta.firstListenedAt) > Date.parse(archive.firstListenedAt || '')) {
        throw new Error('Restored history did not pass the local archive coverage check.');
      }
      await history.applyToApp();

      let sync = null;
      let warning = null;
      if (!root.LiveVaultListenBrainz?.connection?.()) {
        warning = 'Cloudflare history restored. Connect ListenBrainz under Connections to recover and automatically sync newer listens.';
      } else {
        progress(onProgress, 'Checking ListenBrainz for missing or newer listens…');
        try {
          sync = await root.LiveVaultListenBrainz.syncNow({ full: true, fromAt: archive.lastListenedAt });
        } catch (error) {
          warning = 'Cloudflare history restored, but the ListenBrainz catch-up could not finish: '
            + (error?.message || 'Connection failed.') + ' Retry Restore listening history.';
        }
      }

      meta = await history.getMeta();
      if (!meta || meta.eventCount < 1) {
        throw new Error('Listening history is still incomplete. Existing records were not removed.');
      }
      return {
        eventCount: meta.eventCount,
        firstListenedAt: meta.firstListenedAt,
        lastListenedAt: meta.lastListenedAt,
        archiveCount: archive.eventCount,
        archiveAdded: base.added,
        backupAdded: incrementals.added,
        backedUpChunks: incrementals.verified,
        providerAdded: sync?.added || 0,
        checkedThroughAt: sync?.checkedThroughAt || null,
        warning,
      };
    })().finally(() => { recoveryPromise = null; });
    return recoveryPromise;
  }

  return { restoreAll, isBusy: () => Boolean(recoveryPromise) };
});
