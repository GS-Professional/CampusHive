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
