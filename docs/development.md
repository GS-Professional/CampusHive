# Running CampusHive

Use Node.js 24 and pnpm 11.25.0. Run commands from the repository root unless a step changes directories.

## Local demo

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Visit the Vite URL and select **Explore demo**. The fictional profile is stored in session storage for that tab. Exiting the demo and reopening it restores the edits. Closing the tab normally clears them. No backend or institutional credentials are needed.

## Connect a test institution

1. Create a test Supabase project. Run [the membership migration](../supabase/migrations/202612180001_membership.sql) once in its SQL editor. Leave the hive schema outside the exposed schemas. The public RPCs are the data interface.
2. Replace both example values below with a test institution and an exact email domain you control. Run this once as the database administrator. List additional domains explicitly. A subdomain does not inherit access.

   ```sql
   with campus as (
     insert into hive.institutions(name) values ('Example Institute') returning id
   )
   insert into hive.domains(domain,campus) select 'students.example.edu',id from campus;
   ```
3. Enable Google OAuth in Supabase Auth. Register the Supabase callback URL with Google, configure the provider credentials in Supabase and allow the exact web origin `http://localhost:5173` as a redirect. For this pilot enable only the intended provider and keep email confirmation enabled. Use an institution-managed Google domain. Email domain membership alone does not prove enrolment or staff status.
4. Copy `apps/api/.env.example` to `apps/api/.dev.vars` and `apps/web/.env.example` to `apps/web/.env.local`. Enter the same project URL and publishable key in both. Never use a service role key or provider secret in these files. Use origins without trailing slashes.
5. In one terminal run the API, then start or restart Vite in a second terminal.

   ```sh
   cd apps/api
   pnpm dlx wrangler@4 dev --port 8787
   ```

   ```sh
   pnpm dev --port 5173 --strictPort
   ```

6. Sign in with a test account from the allowed domain. Save the profile, sign out, then sign in again and confirm persistence. A verified account from an unlisted domain must receive a membership error. Add a second test institution and confirm that a request for a member of that campus returns 404.

## Request flow

The React client initiates Google sign-in with PKCE. Hono forwards the user token and publishable key to Supabase PostgREST, which validates the token. The database uses the caller identity and confirmed address from Supabase Auth. New members receive the student role. Administrators manage roles and suspensions in the database. A suspended user cannot rejoin by signing in again.

| Route | Purpose |
| --- | --- |
| POST /api/join | Provision a membership once or check the existing membership |
| GET /api/me | Read the caller's profile |
| PUT /api/me | Replace the editable fields name, programme, department, batch, bio and interests |
| GET /api/profiles/{id} | Read an active peer in the same institution |

## Verification

```sh
pnpm build
pnpm test
pnpm exec playwright install chromium
pnpm e2e
```

The build checks TypeScript and produces the web bundle in `apps/web/dist`. Vitest runs the SQL migration on PGlite with a minimal simulated auth schema and exercises Hono with a mocked upstream. Playwright uses synthetic provider and API responses at desktop and mobile widths. Set CHROMIUM_PATH to reuse a local Chromium binary. These tests do not exercise hosted Supabase, Google or Cloudflare. Complete step 6 before inviting students.

## Course board

After the membership migration, apply [the course migration](../supabase/migrations/202612180002_courses.sql) in a Supabase project with Storage enabled. It creates a private `course-files` bucket and policies. The local SQL tests simulate the storage metadata tables. They do not upload files to Supabase.

Courses are maintained by an administrator. Replace the example domain with one from the membership setup. This query creates a sample hub for that institution.

```sql
insert into hive.courses(campus, code, title, topics)
select campus, 'CS501', 'Machine Learning',
       array['Maximum likelihood','Linear regression','Clustering']
from hive.domains where domain = 'students.example.edu'
on conflict (campus, code) do nothing;
```

Open **Course feed** and choose a course. Publish a question, sign in as a second student, reply, then return to the first account to accept the answer. Search by answer text, check the solved badge, and verify bookmarks remain personal. A third account from another institution should see neither the post nor its file.

The authenticated endpoint `POST /api/board` takes a JSON action. The database resolves the caller and institution. The private tables have no direct client grants.

| Action | Fields |
| --- | --- |
| courses | None |
| feed | Optional course UUID, topic, q, filter and offset. Returns 20 newest matching posts per page. |
| publish | course, topic, kind (question or note), title, body and optional attachment path |
| replies | post UUID |
| reply | post UUID and body |
| accept | post and reply UUIDs |
| vote or save | post UUID and enabled boolean |

Search uses case-insensitive substring matching. Each post can link one PNG, JPEG or PDF. The browser uploads directly under the caller's campus and member IDs. The private bucket caps files at 5 MiB. Only published attachments are readable by members of that institution. Demo files use tab session storage with a 1 MiB limit per file and are also subject to the browser's total quota.

Before a wider rollout, add per-user upload quotas, content inspection and cleanup for uploads left behind when publication fails. File type filters alone do not establish that a file is safe. Course version history, personalized ranking and semantic matching remain future work.

## Communication and moderation

Apply [the community migration](../supabase/migrations/202612180003_community.sql) after the course migration. It adds the private chat bucket and the recipient-only alerts table. When the Supabase Realtime publication exists, the migration adds the alerts table to it. Check that Postgres Changes is enabled for `public.hive_alerts`. Do not publish the private message tables.

The Inbox loads active campus members and the latest 50 notifications. While open it subscribes to alert inserts, fetches fresh data on reconnection and checks again every 30 seconds. An alert contains a label and recipient information. Private message text and attachments are fetched separately. Notifications are in-app only.

The authenticated `POST /api/community` endpoint accepts these actions.

| Action | Input and behavior |
| --- | --- |
| inbox, seen | Read the directory and alerts, or mark the caller's alerts read. |
| request, accept, decline | Pass a peer UUID. Only the recipient can accept or decline. After a decline only the person who declined can initiate a new request. |
| send, history | Pass a peer UUID. Sending requires text and optionally a chat object path. History returns 100 messages at a time, with an optional offset. |
| block, unblock | Pass a peer UUID. Blocking stops access to the conversation and files in both directions. A new request and acceptance are required after unblocking. Existing history returns when both agree. |
| report | Provide a reason and one post, reply or message UUID. A message report shares that message text with campus moderators. |
| reports, resolve, suspend | Moderators can review same-campus reports and record a decision by report UUID. Suspension disables student membership. A reviewer cannot handle a case they filed or one against themselves. |

Private means access-controlled. The system does not provide end-to-end encryption. Blocking cannot retract downloaded files. Chat files follow the course file types and size caps in a separate bucket. Anonymous questions cannot include attachments because course paths identify uploaders. The author and their follow-up replies appear as “Anonymous asker” to other students. Moderators can see account identifiers on reported items. Administrators with database access can inspect the underlying records.

Per-minute limits are 40 messages, five requests, five reports, 15 blocks and 15 each of posts, replies and answer acceptances. These counters apply to successful RPC operations. They do not limit raw storage uploads. Plan storage quotas and retention for messages, alerts and moderation records before opening registration.

### Hosted acceptance checks

1. Use two approved test accounts and one additional student in the same campus. Accept a request, send a formatted message and file, and verify delivery in a second browser without refreshing.
2. Reconnect the receiving browser and confirm history and attachment access. Confirm the third account cannot read the messages, alerts or file.
3. Report one message. With a separate moderator account, confirm only that message appears as evidence, then resolve the report.
4. Block the sender and verify a new send and file download fail. Unblock and confirm that messaging still requires consent.
5. Publish an anonymous question and follow up. Inspect the other student's feed and replies for author identifiers. Confirm attachments are unavailable for anonymous questions.

The browser demo uses fictional peers and session storage. It does not send reports, connect to another browser or simulate live delivery. SQL tests use local PostgreSQL with simulated authentication and storage metadata.
