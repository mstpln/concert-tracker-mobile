'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const resolveQaOutputPath = require('./qa-output-path');

const root = process.cwd();
const out = resolveQaOutputPath(root, process.env.QA_OUTPUT_DIR);
const sourceId = process.env.QA_BUILD_ID || process.env.GITHUB_SHA || process.env.CF_PAGES_COMMIT_SHA || 'local-qa';
const id = String(sourceId).replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 80) || 'local-qa';
const liveReload = process.env.QA_LIVE_RELOAD === '1';
const shell = [
  'onboarding.css', 'SETUP.md',
  'app.css', 'v72Corrections.css', 'listeningV81.css', 'concertCardsV86.css', 'bandmarkrV87.css', 'listeningReviewRollout.css', 'toplistV96.css', 'trustedListeningV99.css', 'gau2SettingsV118.css', 'settingsV123.css', 'stateFeedbackV129.css', 'nextConcertV138.css', 'nextConcertV139.css', 'nextConcertV140.css', 'nextConcertV146.css', 'startVisualV147.css', 'nextConcertV148.css', 'alignedUiV143.css', 'alignedListeningBandsV144.css', 'startStatsV149.css', 'appUpdateAub1V153.css', 'appUpdateAub2V155.css', 'appUpdateAub3V156.css', 'venueMetadataV158.css', 'mergedNextConcertV167.css', 'nextConcertEventGroupV169.css', 'discoverV170.css', 'discoverCorrectionsV171.css', 'discoverFilterPillsV172.css', 'startConcertTabsV181.css', 'musicSectionsV183.css', 'musicCardIntegrationV184.css', 'bandmarkrLightV186.css', 'bandmarkrVisualV187.css', 'geoFilterPreloadV143.js', 'app.js', 'alignedUiV143.js', 'nextConcertV138.js', 'nextConcertV140.js', 'nextConcertV146.js', 'nextConcertV148.js', 'interactionFeedbackV129.js', 'stateFeedbackIntegrationV129.js', 'providerReleaseCleanupV135.js', 'gau2SettingsV118.js', 'settingsV123.js', 'settingsAutomationReportingV145.js', 'listeningReviewRollout.js', 'listeningReviewReconcile.js', 'listeningCanonicalActivation.js', 'listeningPreparationRecovery.js', 'listeningPreparationV121.js', 'gau5PreparationIntegrationV121.js', 'listeningSpotifyIdentityReview.js', 'listeningSpotifyIdentityReviewUi.js', 'listeningIdentityPacingV105.js', 'listeningIdentityCompletionV104.js', 'listeningIdentityRecordingV106.js', 'listeningIdentityGroupingV104.js', 'devicePrivacy.js',
  'browserFetchPolicy.js', 'v72Corrections.js', 'v72FinalAdjustments.js',
  'securityHardening.js', 'listeningInsightsV81.js', 'listeningV81BootFix.js', 'listeningV81ReviewFix.js', 'listeningV82Corrections.js', 'listeningV82GenreFix.js', 'listeningV82FailSafe.js', 'listeningV83ChartFix.js', 'listeningV83WindowFix.js', 'listeningV84ChartRenderFix.js', 'listeningV85RankingAndStatsUnits.js', 'toplistStatsV96.js', 'toplistV96.js', 'spotifyListeningMetadataV99.js', 'spotifyListeningAlbumArtworkV113.js', 'spotifyListeningMetadataV101.js', 'trustedListeningV99.js', 'uiPerformanceV126.js', 'uiPerformanceV127.js', 'alignedListeningBandsV144.js', 'startStatsV149.js', 'appUpdateAub1V153.js', 'appUpdateAub1V153Corrections.js', 'appUpdateAub3CorrectionV157.js', 'venueMetadataModelV158.js', 'canonicalIdentityV174.js', 'canonicalEventGroupV174.js', 'venueMetadataV158.js', 'canonicalIdentityRuntimeV174.js', 'venueMetadataLookupPerformanceV166.js', 'venueNavigationPerformanceV166.js', 'venueNavigationRenderPerformanceV166.js', 'mergedNextConcertV167.js', 'nextConcertEventGroupV169.js', 'discoverModelV170.js', 'discoverProviderV170.js', 'discoverV170.js', 'discoverCorrectionsV171.js', 'discoverFilterPillsV172.js', 'startConcertTabsV181.js', 'musicSectionsV183.js', 'musicCardIntegrationV184.js', 'bandmarkrLightV186.js', 'dataLib.js', 'europeScopeV160.js', 'listeningStats.js', 'listeningStatsV81.js',
  'listeningFixtures.js', 'listeningFixturesV99.js', 'listeningIdentityContracts.js', 'listeningDerivedStorage.js', 'listeningDerivedMigration.js',
  'listeningBandActivity.js', 'spotifyHistoryImport.js', 'listeningVaultBridge.js', 'listeningVault.js', 'listeningHistoryV2.js',
  'listeningIncrementalVault.js', 'listenbrainzSync.js', 'listeningRecoveryV203.js', 'listenbrainzReportingV145.js', 'spotifyHistoryBootstrap.js', 'icons.js',
  'lineupRoleV155.js', 'eventModelV156.js', 'conflictMerge.js', 'remoteStore.js', 'ownedTickets.js', 'musicbrainzState.js',
  'providerIdentityState.js', 'weather.js', 'spotifyUser.js', 'spotifyUserV100.js', 'version.js',
  'manifest.json',
];

for (const file of shell) {
  if (!fs.existsSync(path.join(root, file))) throw new Error(`QA build is missing required shell file: ${file}`);
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'icons'), { recursive: true });
fs.mkdirSync(path.join(out, 'assets', 'listening'), { recursive: true });
for (const file of shell) fs.copyFileSync(path.join(root, file), path.join(out, file));
const listenbrainzSource = path.join(out, 'listenbrainzSync.js');
fs.writeFileSync(
  listenbrainzSource,
  fs.readFileSync(listenbrainzSource, 'utf8').replace(
    'https://api.listenbrainz.org',
    'https://qa.invalid/listenbrainz'
  )
);
for (const file of fs.readdirSync(path.join(root, 'icons'))) fs.copyFileSync(path.join(root, 'icons', file), path.join(out, 'icons', file));
for (const file of fs.readdirSync(path.join(root, 'assets', 'listening'))) fs.copyFileSync(path.join(root, 'assets', 'listening', file), path.join(out, 'assets', 'listening', file));
for (const file of ['qa/qa-bootstrap.js', 'qa/qa.css', 'qa/fixtures/qa-fixtures.js', 'qa/qa-v77-fixtures.js']) {
  fs.copyFileSync(path.join(root, file), path.join(out, path.basename(file)));
}

let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
html = html.replace(
  /<meta http-equiv="Content-Security-Policy" content="[^"]*" \/>/,
  '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; connect-src \'self\' https://qa.invalid; img-src \'self\' data: blob:; style-src \'self\' \'unsafe-inline\'; script-src \'self\'; worker-src \'self\' blob:; object-src \'none\'; base-uri \'none\'; form-action \'self\'; frame-src \'none\'" />'
);
html = html.replace('</head>', '<link rel="stylesheet" href="qa.css" /></head>');
html = html.replace(
  '<script src="ownedTickets.js"></script>',
  '<script src="qa-fixtures.js"></script><script src="qa-v77-fixtures.js"></script><script src="qa-build-config.js"></script><script src="qa-bootstrap.js"></script><script src="ownedTickets.js"></script>'
);
html = html.replace(
  '<script src="app.js"></script>',
  '<script src="listeningFixtures.js"></script><script src="listeningFixturesV99.js"></script><script src="app.js"></script>'
);
if (liveReload) html = html.replace('</body>', '<script src="qa-live-reload.js"></script></body>');
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(
  path.join(out, 'qa-build-config.js'),
  `window.__LIVEVAULT_QA_BUILD_ID__ = ${JSON.stringify(id)};\nwindow.__LIVEVAULT_QA_LIVE_RELOAD__ = ${liveReload};\n`
);
if (liveReload) fs.writeFileSync(path.join(out, 'qa-live-reload.js'), '');

let sw = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
sw = sw
  .replace(/const CACHE_NAME = 'concert-tracker-shell-' \+ CACHE_NAME_LITERAL;/, `const CACHE_NAME = 'concert-tracker-qa-' + CACHE_NAME_LITERAL + '-${id}';`)
  .replace(
    /(['"]\.\/version\.js['"],)/,
    "$1\n  './qa-fixtures.js',\n  './qa-v77-fixtures.js',\n  './qa-build-config.js',\n  './qa-bootstrap.js',\n  './qa.css',\n  './listeningFixtures.js',\n  './listeningFixturesV99.js',"
  )
  .replace(
    "k.startsWith('concert-tracker-shell-') && k !== CACHE_NAME",
    "k.startsWith('concert-tracker-qa-') && k !== CACHE_NAME"
  );
if (!sw.includes("k.startsWith('concert-tracker-qa-') && k !== CACHE_NAME")) {
  throw new Error('QA build could not scope service-worker cache cleanup to the QA namespace');
}
if (!sw.includes("'./qa-bootstrap.js'")) {
  throw new Error('QA build could not add synthetic fixture files to the service-worker shell cache');
}
fs.writeFileSync(path.join(out, 'service-worker.js'), sw);

fs.writeFileSync(path.join(out, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
fs.writeFileSync(path.join(out, '_headers'), "/*\n  X-Robots-Tag: noindex, nofollow, noarchive\n  Referrer-Policy: no-referrer\n  X-Content-Type-Options: nosniff\n  Content-Security-Policy: default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'\n");

const forbidden = ['bands.json', 'concerts.json', 'news.json', 'apiUsage.json', 'discoverRecommendations.json', '.env'];
const files = fs.readdirSync(out, { recursive: true });
for (const file of files) {
  if (forbidden.includes(path.basename(file)) || /ticket-files|\.pem$|\.key$/i.test(file)) throw new Error(`QA build rejected unsafe file name: ${path.basename(file)}`);
}
for (const src of [...html.matchAll(/(?:src|href)="([^"#?]+)"/g)].map((match) => match[1])) {
  if (!src.startsWith('http') && !fs.existsSync(path.join(out, src))) throw new Error(`QA build generated missing shell reference: ${src}`);
}
for (const script of [...html.matchAll(/<script src="([^"]+)"/g)].map((match) => match[1])) {
  if (!fs.existsSync(path.join(out, script))) throw new Error(`QA build omitted frontend module: ${script}`);
}
fs.writeFileSync(path.join(out, 'qa-build.json'), `${JSON.stringify({ synthetic: true, buildId: id, checksum: crypto.createHash('sha256').update(id).digest('hex').slice(0, 12) }, null, 2)}\n`);
console.log(`Built synthetic QA preview: ${path.relative(root, out)} (${id}${liveReload ? ', live reload' : ''})`);