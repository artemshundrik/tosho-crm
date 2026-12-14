# AGENTS.md

This repository has project-specific Codex guidance. Start here before broad exploration.

## Required Read Order

1. Read [docs/CODEX_PROJECT_GUIDE.md](/Users/artem/Projects/tosho-crm/docs/CODEX_PROJECT_GUIDE.md).
2. If the task touches schema, roles, storage, observability, or cross-table behavior, read [docs/DB_MAP.md](/Users/artem/Projects/tosho-crm/docs/DB_MAP.md).
3. For implementation and verification patterns, read [docs/CODEX_WORKFLOWS.md](/Users/artem/Projects/tosho-crm/docs/CODEX_WORKFLOWS.md).
4. If the task touches RLS, storage buckets, Netlify functions, auth, privileged Supabase writes, secrets, or webhooks, read [docs/SECURITY.md](/Users/artem/Projects/tosho-crm/docs/SECURITY.md) and run its pre-merge checklist.

## Deploy Rule — Never Push Unasked

**`git push` costs real money. Committing does not.**

Every push to `origin/main` triggers a Netlify production deploy billed at a flat 15 credits
(≈$0.15), regardless of commits or build time. That is a price, not a monthly quota: never
scare with "N deploys left". Failed deploys, rollbacks and previews are free. Full policy:
[docs/DEPLOY_POLICY.md](/Users/artem/Projects/tosho-crm/docs/DEPLOY_POLICY.md).

- **Commit freely, locally.** Verify with `npm run typecheck` + `npm run lint` before each commit. Free.
- **Never push on your own initiative.** Not "to be safe", not "so it isn't forgotten", not after a
  successful verification. Batching many commits into one push costs the same as pushing one.
- **Push only when** (a) Artem explicitly says so in the current conversation — «пушимо», «викочуй»,
  «деплой» — or (b) it is a hotfix for a broken production that is blocking people. Report (b) in the
  same reply.
- **Otherwise, end the turn with the batch report:** how many commits are staged for release and what
  they are. Then wait. Do not push, do not argue for pushing.
- Local review happens on `npm run dev`, never by deploying to prod "to take a look".

Enforced in `.claude/settings.json`: a `PreToolUse` hook (`.claude/hooks/confirm-push.sh`) intercepts
`git push` and forces a confirmation prompt, plus a `permissions.ask` rule. Do not re-add
`Bash(git push *)` to any `allow` list — that disables the guard.

## Trust Order

When sources disagree, use this order:

1. `AGENTS.md`
2. `docs/CODEX_PROJECT_GUIDE.md`, `docs/DB_MAP.md`, `docs/CODEX_WORKFLOWS.md`, `docs/SECURITY.md`, `docs/DEPLOY_POLICY.md`
3. current tracked code in `src`, `netlify/functions`, `scripts`, `ops`, `netlify.toml`
4. tracked SQL scripts in `scripts/*.sql`
5. operational or handoff docs such as `docs/BACKUP.md`, `docs/SERVICES_ACCESS_REGISTRY.md`, `docs/DIRECTOR_ACCESS_HANDOFF.md`, `docs/HANDOFF_SIMPLE_TEMPLATE_UA.md`, `docs/ONEPASSWORD_FILL_CHECKLIST.md`
6. local machine state for machine-specific tasks such as backup automation, launchd jobs, or local env files

## Working Rules For This Repo

- Do not start with broad repo-wide search if the task clearly belongs to a known domain. Use the canonical entrypoints in `docs/CODEX_PROJECT_GUIDE.md` first.
- Reuse existing workspace, permission, notification, attachment, and order-derivation helpers before introducing new patterns.
- For teammate avatars, reuse the canonical chain: `src/lib/workspaceMemberDirectory.ts` + `src/lib/avatarUrl.ts` + `src/components/app/avatar-kit.tsx`. Do not ship ad hoc avatar lookups or raw storage-path rendering when an existing helper already resolves/caches the reference.
- For customer/lead/company logos, reuse `src/lib/customerLogo.ts`, normalized `customer_logo_url` fields, and `EntityAvatar`. Do not introduce one-off logo fallback logic in pages when a shared normalized source already exists.
- Treat `tosho` as the main app schema unless code explicitly uses `public` for an integration table or helper function.
- Design tasks are primarily `activity_log`-backed entities with metadata, not a simple `design_tasks` table. Confirm this model before changing design flows.
- Orders/production screens use derived records assembled in `src/features/orders/orderRecords.ts`; do not assume `tosho.orders` alone explains the UI.
- For user-initiated server actions, prefer the established pattern: user-scoped auth/RLS check first, privileged write second.
- Security is a required review dimension for any change touching RLS, storage, Netlify functions, auth, secrets, or webhooks: every new table needs RLS (deny-by-default, never RLS-off with anon/authenticated grants); every function must verify the JWT AND authorize the action (never trust body-supplied user_id/role); webhooks fail closed. Follow [docs/SECURITY.md](/Users/artem/Projects/tosho-crm/docs/SECURITY.md) and prove isolation by simulating roles in `psql` (`set role anon` / `set_config('request.jwt.claims', ...)`), don't eyeball it.
- When a change adds or updates tracked SQL in `scripts/*.sql`, apply the migration yourself against the configured Supabase/Postgres database using available local credentials such as `.env.backup`/`BACKUP_DB_URL` and `psql`; do not ask the user to run SQL manually unless database access is actually blocked.
- Be conservative around permissions, route/module access, quote workflow state, design-task metadata contracts, attachment deletion, and admin observability queries.
- Treat performance as a required review dimension for every change. Reuse caches/directories before adding queries, avoid N+1 lookups or broad unbounded reads, and sanity-check whether the first render now does more work than before.
- Treat backup/ops automation as a partially legacy zone. Verify actual tracked files and local machine state before relying on old doc snippets.
- Finishing a task means committed + verified, never pushed. "Done" is a batch report, not a deploy — see the `Deploy Rule` above and [docs/DEPLOY_POLICY.md](/Users/artem/Projects/tosho-crm/docs/DEPLOY_POLICY.md).

## Task Workflows — Fix And Feature

Two required flows. They map onto the installed `superpowers` skills — invoke the named skill, don't wing it.

### Fixing a bug / error  (docs → root cause → fix → verify)

1. **Docs first.** Read the canonical docs before touching code — the `Required Read Order` above (`docs/CODEX_PROJECT_GUIDE.md` → domain files → `docs/DB_MAP.md` → `docs/CODEX_WORKFLOWS.md`; `docs/SECURITY.md` if the bug is on a security surface). Do not open with a broad repo-wide search. For the giant pages use `docs/LARGE_FILES_MAP.md` offsets.
2. **Root cause before fix.** Invoke `superpowers:systematic-debugging`. For any bug that defies static analysis or resists a first fix, instrument and get runtime evidence before claiming a cause — don't ship theories. This repo has psql role-simulation + row read-back for exactly this (`docs/SECURITY.md` §"Verify by simulating the role").
3. **Fix** — reuse canonical helpers; stay conservative in the flagged zones above.
4. **Verify immediately.** `npm run check:fast` — 11 s, no excuse to skip. Lint (`oxlint`) must be CLEAN (0 errors + 2 known warnings as of 14.12.2026: TanStack Virtual in `KanbanVirtualList.tsx` + an `any` in `quoteImportResearch.test.ts`; the "baseline is red" era ended, so a red/grown lint means YOU broke it), then exercise the actual flow. Invoke `superpowers:verification-before-completion` — evidence before "done", never a bare success claim.

### New feature  (document → build → verify)

1. **Document first.** Invoke `superpowers:brainstorming` to scope, then `superpowers:writing-plans`. Non-trivial features get a short design doc following the existing `docs/*_DESIGN.md` pattern (FINANCES / TELEGRAM / VCHASNO).
2. **Build to the plan** — reuse workspace/permission/notification/attachment/order helpers; run the `New Route Or Module Checklist` below if a route or module changes.
3. **Verify** — `npm run typecheck` + `npm run lint` + exercise the flow; run `/security-review` if it touches RLS, Netlify functions, auth, secrets, or webhooks.
4. **Done = documented + built + verified**, not just "code written".

## New Route Or Module Checklist

If a task adds or changes a top-level route or module, check these surfaces:

- `src/App.tsx`
- `src/routes/routePreload.ts`
- `src/layout/AppLayout.tsx`
- `src/components/app/CommandPalette.tsx`
- `src/components/app/TabBar.tsx` for mobile top-level sections
- `src/lib/workspaceMemberDirectory.ts` and `src/pages/TeamMembersPage.tsx` if module access is involved

## If The Task Is Ambiguous

Use this order:

1. project guide
2. domain files
3. DB map
4. workflow guide
5. only then broader search
