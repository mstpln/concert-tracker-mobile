# GitHub repository settings

## Goal

Repository settings should protect `main`, keep pull-request QA visible and preserve the existing manual production boundaries. These recommendations do not require GitHub Enterprise.

## General repository options

In **Settings → General**:

- deliberately retain public repository visibility; keep all credentials, sensitive personal information and private application data out of source and artifacts; private user data remains protected by the Cloudflare Worker and R2;
- keep pull requests enabled;
- optionally enable automatic deletion of merged head branches;
- keep auto-merge disabled; the owner must explicitly authorize each merge;
- keep GitHub Pages configured from `main` as it is today;
- do not change the production Pages source while reviewing the QA foundation.

## Rules for `main`

The owner approved this configuration on 2026-12-28. It was activated the same day and verified via GitHub REST: repository ruleset ID `30716535`, `enforcement: active`, `refs/heads/main` only, empty `bypass_actors`, `current_user_can_bypass: never`, all four status checks bound to GitHub Actions integration ID `15368`, and `main` reports `protected: true`. See LIVEVAULT_STATE.md for the implementation record.

In **Settings → Rules → Rulesets**, use one branch ruleset named **Bandmarkr – Protect main**:

- enforcement: Active; target: `main` only; no permanent bypass list, including administrators;
- require a pull request before merging, with zero approving reviews; do not require Code Owners, additional reviewers or conversation resolution;
- require status checks to pass, with branches up to date before merging;
- required checks from GitHub Actions: `Unit and safety checks`, `GitHub Pages artifact safety`, `Mobile Chromium QA`, `Desktop Chromium QA`;
- block force pushes and restrict deletion;
- preserve available merge methods and keep auto-merge disabled;
- do not require deployments, external previews, manual workflow checks, linear history, signed commits or a merge queue. Continue applicable CodeQL and diff review as part of the manual release gate.

If an existing QA check is not selectable, obtain fresh results using a reviewed documentation-only PR; do not weaken the gate or trigger production research. No merge before both required checks and explicit owner authorization (`Merge it`). A merge can trigger existing Pages and QA preview deployments; separately obtain relevant production approval.

Rollback: with explicit owner authorization, temporarily set the ruleset to Disabled, diagnose the issue, then restore and verify Active. Keep the existing manual merge gate during any temporary disablement. A ruleset change alone does not require an app build/version bump.

## Actions secrets and variables

In **Settings → Secrets and variables → Actions**:

- retain the existing `CF_WORKER_ENDPOINT` secret;
- add `CF_WORKER_READ_TOKEN` only after the read-only Worker route is deployed;
- optionally add `PRODUCTION_APP_URL` as a repository variable, otherwise the smoke script uses the established GitHub Pages URL;
- keep provider secrets limited to the existing research workflows;
- never expose `API_TOKEN`, provider keys, R2 credentials or personal data to PR QA or Cloudflare Pages preview builds.

The read-only token must be different from the full `API_TOKEN`. It is intended only for `GET /qa-smoke` and must not authorize raw JSON, ticket files or writes.

## Actions permissions

Keep workflow permissions read-only unless a specific workflow has a reviewed need for additional access. The PR QA, Full PWA QA and Production smoke workflows should use `contents: read`. They must not receive write access to repository contents, deployments, issues or pull requests.

Keep the existing research and data-write workflow concurrency behavior unchanged. QA workflows must not share or cancel the production data-write concurrency group.

## Security features

Enable the repository's available secret scanning and push protection options where offered. Treat any detected credential, production JSON file, ticket PDF, archive or environment file in a pull request as a release blocker.

## Manual production smoke setup

After the Worker code is merged and manually deployed in Cloudflare:

1. Create a strong `READ_ONLY_TOKEN` Worker secret that differs from `API_TOKEN`.
2. Add the same value to GitHub as `CF_WORKER_READ_TOKEN`.
3. Confirm `CF_WORKER_ENDPOINT` points to the production Worker base URL.
4. Run **Actions → Production smoke → Run workflow** manually.
5. Verify the workflow reports only aggregate counts and schema status.

Do not run the production smoke workflow before the matching Worker route and secret are deployed. The workflow is intentionally manual and must not be attached to pull requests or scheduled runs.

## GitHub Desktop

GitHub Desktop is not needed for webview-first branch updates or PR review. Pull the repository there only before starting later work in the local Codex checkout. Do not use GitHub Desktop to merge this PR unless the user has explicitly said `Merge it`.
