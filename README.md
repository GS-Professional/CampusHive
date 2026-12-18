<h1 align="center">CampusHive</h1>
<p align="center"><strong>Knowledge that stays beyond graduation.</strong></p>

![Two students reviewing an answered question on CampusHive](docs/assets/campushive.webp)

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#implementation-tracker">Implementation tracker</a>
</p>

CampusHive is a campus-only platform for asking questions, sharing course material and learning from earlier batches. Each course has a permanent home where students can find explanations by syllabus topic, follow a discussion on a specific page of a PDF, or ask a classmate for help in private.

> **Phase 4 · Local preview available** — Explore course revision, PDF discussions, mentorship, project teams and private chat with fictional data. Institutional sign-in requires a configured Supabase project and an approved email domain. Live verification and deployment are pending.

## Run the demo

With Node.js 24 and pnpm 11.25.0 installed, run the following from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the local URL and choose **Explore demo**. Choose **Course feed** and open Machine Learning. Expand the likelihood question, accept the suggested answer, then search for “strictly increasing” to find it again. You can also publish a Markdown post, preview equations, vote and bookmark. Open **Inbox**, accept Maya’s request and send a message with an equation or attachment. Demo changes stay in the current tab.

To try the academic tools, open **Course feed → Machine Learning → Exam revision**. Mark a topic, start a question about log-likelihood and preview a related answer. Attach a small PDF to a knowledge post, choose **Annotate PDF** and mark a region on a page. Use **Mentors & teams** to explore opportunities. See [development and verification](docs/development.md) for database setup, OAuth and tests.

## How a question becomes a course resource

Imagine you're reading page 37 of a Machine Learning handout. The lecturer takes the logarithm of the likelihood and skips a step.

1. **Ask in context.** Highlight the equation and ask, “Why does taking the log leave the maximum in the same place?”
2. **Find earlier work.** CampusHive suggests related answers from previous semesters, with the syllabus version and source page attached.
3. **Resolve the doubt.** A classmate explains that the logarithm is strictly increasing on positive values. You mark the answer as accepted.
4. **Pass it on.** Next year's students can find that explanation under *Maximum Likelihood Estimation*, even if their handout has different page numbers.

A private discussion stays between its participants. They can agree to share a separate summary with the course.

## Features

The tables describe the intended product, including future features. The [implementation tracker](#implementation-tracker) groups them by delivery milestone.

### Course hubs and discovery

| Feature | What students can do |
| --- | --- |
| Course hubs | Browse by department, programme, course code and semester. Find the syllabus, notes, tutorials, past papers and discussions together. |
| Topic pages | Open a syllabus topic to see linked questions, worked examples, reference material and contributions from earlier batches. |
| Personal feed | Follow courses, communities and interests. Save useful posts in private collections. |
| Search and duplicate suggestions | Filter by topic, term, content type or answer status. See similar questions while composing a post. Preview related questions and accepted answers using local term and topic matching. |
| Revision mode | Work through a syllabus checklist, review saved explanations and previous exam questions, and track revision progress. |
| Content history | Compare edits, flag outdated material, link corrections and indicate which syllabus versions an explanation covers. |

### Questions and knowledge sharing

| Feature | What students can do |
| --- | --- |
| Q&A | Post a doubt, answer, comment, vote and accept a solution. Course staff can separately endorse an answer. |
| Knowledge posts | Publish a tutorial, derivation, project write-up or study guide with images, PDFs and permitted source files. |
| Rich formatting | Use Markdown, LaTeX, highlighted code and tables in posts, answers and chat. Preview diagrams in long-form posts. |
| PDF discussions | Mark a rectangular region or an entire page, including scanned pages. Keep a personal annotation or start a shared thread tied to that document version. |
| Anonymous questions | Hide your name on questions and follow-ups. Anonymous questions exclude files. Moderators can identify reported authors. |

### People and collaboration

| Feature | What students can do |
| --- | --- |
| Verified profiles | Sign in with an approved institutional account. Display a programme, batch, skills, interests and contributions. |
| Private messaging | Accept or decline chat requests, exchange formatted messages and files in real time, and block or report abuse. |
| Doubt rooms | Invite peers from a question into a live discussion with a shared editor, whiteboard and documents. |
| Mentorship | Offer help on selected topics, set availability and request guidance from volunteers across batches. |
| Project teams | Advertise open roles, skills, expected time commitment and a repository link. Review requests to join. |
| Notifications | Receive alerts for answers, mentions, accepted solutions and messages. |
| Mobile access | Install the web app on a phone or tablet and choose light, dark or AMOLED black themes. |

## Architecture

The proposed design keeps the application logic in one TypeScript API. Course management, publishing, messaging and moderation are separate modules in the same deployment. PostgreSQL stores the records that need to survive a disconnected client or a missed live update.

```mermaid
flowchart TD
    Web["React web app on Cloudflare Pages"] -->|"Sign in"| Auth["Supabase Auth"]
    Web -->|"Authenticated requests"| API["Hono API on Cloudflare Workers"]
    API -->|"Verify token"| Auth
    API -->|"Membership and content queries"| DB[("PostgreSQL")]
    API -->|"Authorize file access"| Files["Private object storage"]
    Web -->|"Time-limited upload or download"| Files
    DB -->|"Permitted changes"| Live["Supabase Realtime"]
    Live -->|"Messages and notifications"| Web
```

### How course history works

A course keeps its identity across semesters. Each offering records the term and syllabus it used. A question can belong to a durable topic while retaining the exact source that prompted it.

```mermaid
flowchart TD
    Campus["Institution"] --> Course["Course"]
    Course --> Term["Semester offering"]
    Course --> Topic["Course topic"]
    Term --> Syllabus["Syllabus version"]
    Syllabus -->|"Includes"| Topic
    Term --> PDF["Document version"]
    PDF --> Anchor["Page and highlighted region"]
    Anchor -->|"Optional context"| Question["Question"]
    Topic --> Question
    Question --> Answer["Answers and revisions"]
```

A replacement PDF gets a new version. Existing annotations stay on the original pages until someone explicitly links them to the new material.

### Access and privacy

- **Campus membership** — Verify institutional identity and check active membership for each request. Assign staff and moderator permissions separately from sign-in.
- **Data isolation** — Enforce institution, course and conversation boundaries in the API and PostgreSQL row-level security policies. Apply the same visibility rules to search results and live subscriptions.
- **Private files** — Check membership before issuing short-lived file links. Validate file type and size and enforce upload quotas.
- **Community controls** — Support reporting, blocking, rate limits and an audit trail for moderator actions. Keep anonymous author mappings out of ordinary profile and post responses.
- **Public demo** — Use a separate set of synthetic accounts and course material so visitors can explore the product without seeing student data.

### Proposed technology stack

| Area | Tools |
| --- | --- |
| Web interface | React, Vite, TypeScript, Tailwind CSS, shadcn/ui |
| Data fetching and UI state | TanStack Query, Zustand |
| API and validation | Hono, Zod, Drizzle ORM |
| Data and search | PostgreSQL full-text search, later pgvector |
| Identity, messaging and files | Supabase Auth, Realtime and Storage, with Cloudflare R2 as an optional storage expansion |
| Publishing and annotation | react-markdown, remark-gfm, KaTeX, Shiki, PDF.js |
| Live collaboration | Yjs and Excalidraw |
| Development and tests | pnpm workspaces, Docker Compose, Vitest, Playwright |
| Hosting | Cloudflare Pages and Workers, Supabase |

## Implementation tracker

**Next milestone** — Verify sign-in, live messages, file access, private annotations and staff roles with hosted test accounts. Local tests cover the database policies, API and desktop and mobile workflows.

| Phase | Status | Scope | Completion check |
| --- | --- | --- | --- |
| 0 · Project brief | Complete | Product scope, concept artwork, architecture and roadmap | A contributor can identify the first milestone and its acceptance criteria. |
| 1 · Foundation | Live verification pending | Workspace, schema, migrations, authentication, profiles, roles and responsive layout | A verified student can sign in and edit a profile. Automated tests reject cross-campus access. |
| 2 · Course Q&A | Implemented locally, hosted checks pending | Hubs, topic filters, posts, answers, votes, rich text, attachments, feed, bookmarks and keyword search | A second student can find a question, answer it and retrieve the accepted solution by topic. |
| 3 · Communication | Implemented locally, hosted checks pending | Chat requests, private files, notifications, aliases, reports and blocking | Two consenting users can reconnect and recover messages. A third user cannot read the chat or its files. |
| 4 · Academic tools | Implemented locally, hosted checks pending | PDF discussions, revision mode, content history, related questions, staff endorsements, mentorship and team discovery | A new batch can find an earlier solution and open its original source after a syllabus change. |
| 5 · Collaboration and release | Planned | Live rooms, installable app, themes, accessibility, performance, demo data and deployment | Two clients can collaborate, the public demo is isolated and the end-to-end test suite passes. |

The first campus pilot depends on hosted access checks and upload safeguards. Useful measures include time to first answer, the share of questions resolved and how often a student finds a helpful answer from an earlier semester.
