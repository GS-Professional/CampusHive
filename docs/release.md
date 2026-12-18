# CampusHive pilot deployment

The build has two targets. Cloudflare Pages serves the web app. A separate Worker handles authenticated API requests backed by Supabase. A standalone demo needs only the web build.

## Build and verify

Use Node 24 and pnpm 11.25.0 from the repository root. Install Chromium for Playwright or point CHROMIUM_PATH at a compatible executable.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm test
pnpm build
pnpm check:pwa
pnpm e2e --workers=2
(cd apps/api && pnpm dlx wrangler@4 deploy --dry-run --outdir ../../dist/worker)
```

The browser tests simulate authentication and the room transport. The SQL tests use PGlite. The PWA check uses the production bundle, disables networking, reopens the sample feed, checks the selected theme and verifies cache boundaries. The Worker dry run only bundles the API.

## Choose a deployment

| Component | Configuration |
| --- | --- |
| Demo | Run the root build with all three VITE variables unset. Publish only `apps/web/dist`. The fictional profile, messages, uploads and workspaces stay in the current tab. |
| Database | Apply [migrations](../supabase/migrations) 0001 through 0005 in filename order, once per project. Configure the institution, exact verified domains and courses following [development setup](development.md). |
| Supabase | Enable Google OAuth. Allow the exact Pages origin for redirects. Confirm that `public.hive_alerts` and `public.room_signals` belong to the Realtime publication. Keep the hive schema private and both file buckets non-public. |
| Worker | Deploy from `apps/api` using its wrangler.jsonc. Set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and WEB_ORIGIN in the Worker environment. Use the final HTTPS Pages origin without a trailing slash. |
| Pages | Use repository root as working directory, `pnpm build` as build command and `apps/web/dist` as output. Set VITE_API_URL to the Worker origin, VITE_SUPABASE_URL to the same Supabase project and VITE_SUPABASE_PUBLISHABLE_KEY to its publishable key. Rebuild after changing any VITE variable. |

Keep OAuth client secrets in Supabase's provider settings. Never use a service role key in the frontend or Worker. Keep preview builds isolated from the production database. This deployment does not depend on GitHub Actions.

## Rooms and synchronization

Each accepted pair of chat contacts has one persistent room per question. Opening a room identifies the person initiating the collaboration to their partner. Anonymous posting does not create an anonymous chat. Files and private messages stay in Inbox. Code and drawings are not published to the course.

The editor uses CodeMirror and a shared Yjs text document. Whiteboard strokes are entries in a Yjs array. Clients batch updates, attach retry identifiers and fetch ordered deltas through POST /api/rooms. Realtime carries revision signals only. The client also refreshes on reconnect and every eight seconds while a room is open. Access is checked again for each pull or push.

Unsent edits exist in memory while the workspace is open. Wait for **Synced** before closing. Closing while disconnected may discard local edits. Blocking stops future reads and writes. It cannot erase already displayed content. As with chat, accepting contact again restores access to prior work.

## Device and hosted acceptance

- Use two test accounts in separate browsers. Accept a chat request, open a room from a question and refresh Rooms in the second browser. Type concurrently and draw while one browser temporarily loses connectivity. Confirm automatic convergence, reload persistence and no duplicate strokes. Try a third account and block the partner to verify denial.
- Run the [hosted profile, messaging and academic checks](development.md) including private file downloads and cross-campus isolation.
- On Android, open the HTTPS site, install from the browser menu and launch from the home screen. Try all three themes and test drawing with touch or a pen. Once the static cache is populated, test reopening the standalone demo offline. Live accounts require network access.
- The service worker caches only the static build inventory. OAuth callback URLs, authenticated requests, user files and API data bypass it. Close old tabs before verifying an updated worker. The offline demo is not a backup of campus data.

## Before wider release

Set upload quotas, file inspection, orphan cleanup, backups and retention rules. The room update log is append-only. Measure storage and replay latency, then add validated snapshots and compaction before sustained high-volume use. The database validates envelope sizes and permissions, but does not decode Yjs payloads. Restrict the initial pilot to trusted accounts. Test a restore and retain the preceding web and Worker artifacts for rollback. Restore a database backup in staging before attempting any schema rollback.
