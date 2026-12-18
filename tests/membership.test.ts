import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it, beforeAll, afterAll } from "vitest";
const db = new PGlite();
const user = (n: number) => "00000000-0000-4000-8000-00000000000" + n;
async function login(n: number) {
  await db.exec(
    `reset role;set role authenticated;set request.jwt.claim.sub='${user(n)}'`,
  );
}
async function read(n: number) {
  return (
    await db.query<{ p: Record<string, string> | null }>(
      "select public.campus_profile($1) p",
      [user(n)],
    )
  ).rows[0].p;
}
beforeAll(async () => {
  await db.exec(`create role authenticated;create role anon;create schema auth;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql as $$ select current_setting('request.jwt.claim.sub')::uuid $$;
 grant usage on schema auth to authenticated;`);
  await db.exec(
    readFileSync("supabase/migrations/202612180001_membership.sql", "utf8"),
  );
  await db.exec(`insert into hive.institutions values ('${user(8)}','North'), ('${user(9)}','South');
 insert into hive.domains values ('north.test','${user(8)}'),('south.test','${user(9)}');`);
  for (const [idx, email] of [
    "a@NORTH.test",
    "b@north.test",
    "c@south.test",
    "d@north.test.fake",
    "e@north.test",
    "f@north.test",
  ].entries()) {
    await db.query("insert into auth.users values ($1,$2,$3)", [
      user(idx + 1),
      email,
      idx === 4 ? null : new Date(),
    ]);
    if ([0, 1, 2, 5].includes(idx)) {
      await login(idx + 1);
      await db.exec("select public.join_campus();reset role");
    }
  }
  await db.exec(`reset role;create schema storage;
 create table storage.buckets(id text,name text,public boolean,file_size_limit int,allowed_mime_types text[]);
 create table storage.objects(bucket_id text,name text);
 alter table storage.objects enable row level security;
 grant usage on schema storage to authenticated;
 grant select,insert on storage.objects to authenticated;`);
  await db.exec(
    readFileSync("supabase/migrations/202612180002_courses.sql", "utf8"),
  );
  await db.exec(
    `insert into hive.courses values ('${user(7)}','${user(8)}','ML','Learning',array['MLE']);`,
  );
  await db.exec(
    readFileSync("supabase/migrations/202612180003_community.sql", "utf8"),
  );
  await db.exec(
    readFileSync("supabase/migrations/202612180004_academics.sql", "utf8"),
  );
  await db.exec(
    readFileSync("supabase/migrations/202612180005_rooms.sql", "utf8"),
  );
}, 30000);
afterAll(() => db.close());
it("shows campus peers but hides other campuses in RPC and direct queries", async () => {
  await login(1);
  expect(await read(2)).toMatchObject({
    institution: "North",
    role: "student",
  });
  expect(await read(3)).toBeNull();
  expect((await db.query("select * from hive.members")).rows).toHaveLength(3);
  await login(3);
  expect(await read(1)).toBeNull();
});
it("allows only own editable fields", async () => {
  await login(1);
  await db.query("select public.save_profile($1)", [
    JSON.stringify({
      name: "Asha",
      department: "CS",
      programme: "MTech",
      batch: "2026",
      bio: "Hi",
      interests: "ML",
      role: "faculty",
      id: user(2),
    }),
  ]);
  expect(await read(1)).toMatchObject({ name: "Asha", role: "student" });
  await db.exec(`update hive.members set name='Changed' where id='${user(2)}'`);
  expect((await read(2))?.name).toBe("New student");
  await expect(
    db.exec("update hive.members set role='faculty'"),
  ).rejects.toThrow(/permission denied/);
  await expect(
    db.exec(`update hive.members set campus='${user(9)}'`),
  ).rejects.toThrow(/permission denied/);
});
it.each([4, 5])("rejects unsupported or unverified account %i", async (n) => {
  await login(n);
  await expect(db.exec("select public.join_campus()")).rejects.toThrow(
    /Campus access/,
  );
});
it("denies anonymous requests", async () => {
  await db.exec("reset role; set role anon");
  await expect(db.exec("select public.campus_profile()")).rejects.toThrow(
    /permission denied/,
  );
});
it("prevents suspended accounts from rejoining", async () => {
  await db.exec(
    `reset role;update hive.members set active=false where id='${user(6)}'`,
  );
  await login(6);
  expect(await read(1)).toBeNull();
  await expect(db.exec("select public.join_campus()")).rejects.toThrow(
    /Campus access/,
  );
});

async function board(p: object) {
  return (
    await db.query<{ value: any }>("select public.course_board($1) as value", [
      JSON.stringify(p),
    ])
  ).rows[0].value;
}
it("runs a cross-batch thread and protects files, marks and answer acceptance", async () => {
  await login(1);
  const course = (await board({ action: "courses" }))[0].id;
  const attachment = [user(8), user(1), user(7) + ".pdf"].join("/");
  await db.query("insert into storage.objects values('course-files',$1)", [
    attachment,
  ]);
  const files = async () =>
    (await db.query("select * from storage.objects")).rows;
  expect(await files()).toHaveLength(0);
  const draft = {
    action: "publish",
    course,
    topic: "MLE",
    kind: "question",
    title: "Log?",
    body: "Why?",
    attachment,
  };
  await expect(board({ ...draft, topic: "Wrong" })).rejects.toThrow();
  const post = (await board(draft)).id;
  await login(2);
  expect(await files()).toHaveLength(1);
  await expect(board(draft)).rejects.toThrow();
  await board({ action: "reply", post, body: "Strictly increasing" });
  const reply = (await board({ action: "replies", post }))[0].id;
  await expect(board({ action: "accept", post, reply })).rejects.toThrow();
  for (const action of ["vote", "save", "vote"])
    await board({ action, post, enabled: true });
  expect((await board({ action: "feed", filter: "saved" }))[0].votes).toBe(1);
  await login(1);
  expect(await board({ action: "feed", filter: "saved" })).toEqual([]);
  const other = (await board({ ...draft, title: "Next", attachment: null })).id;
  await expect(
    board({ action: "accept", post: other, reply }),
  ).rejects.toThrow();
  await board({ action: "accept", post, reply });
  expect(
    (await board({ action: "feed", q: "INCREASING", topic: "MLE" }))[0]
      .accepted,
  ).toEqual(reply);
  await login(3);
  expect(await board({ action: "feed" })).toEqual([]);
  expect(await files()).toHaveLength(0);
  await expect(
    db.query("insert into storage.objects values('course-files',$1)", [
      attachment,
    ]),
  ).rejects.toThrow();
  for (const action of ["reply", "save", "vote", "replies", "accept"])
    await expect(
      board({ action, post, reply, body: "Hi", enabled: true }),
    ).rejects.toThrow();
  await expect(board({ ...draft, attachment: null })).rejects.toThrow();
});
async function community(action: string, peer?: number, extra: object = {}) {
  return (
    await db.query<{ v: any }>("select public.community($1) v", [
      JSON.stringify({ action, peer: peer ? user(peer) : undefined, ...extra }),
    ])
  ).rows[0].v;
}
it("requires recipient consent and revokes chat and file access on block", async () => {
  await login(1);
  await expect(community("request", 3)).rejects.toThrow();
  await community("request", 2);
  await expect(community("accept", 2)).rejects.toThrow();
  await expect(community("send", 2, { body: "Hi" })).rejects.toThrow();
  await login(2);
  expect(
    (await community("inbox")).people.find((m: any) => m.id === user(1)).state,
  ).toBe("incoming");
  await community("accept", 1);
  const attachment = user(2) + "/" + user(7) + ".png";
  await db.query("insert into storage.objects values('chat-files',$1)", [
    attachment,
  ]);
  await community("send", 1, { body: "Hello", attachment });
  await db.exec(
    "reset role;insert into auth.users values ('" +
      user(0) +
      "','visitor@north.test',now())",
  );
  await login(0);
  await db.exec("select public.join_campus()");
  await expect(community("history", 1)).rejects.toThrow();
  await expect(community("history", 2)).rejects.toThrow();
  expect(
    (
      await db.query(
        "select * from storage.objects where bucket_id='chat-files'",
      )
    ).rows,
  ).toHaveLength(0);
  expect(
    (await db.query("select * from public.hive_alerts")).rows,
  ).toHaveLength(0);
  await login(2);
  const files = async () =>
    (
      await db.query(
        "select * from storage.objects where bucket_id='chat-files'",
      )
    ).rows;
  await login(1);
  const [message] = await community("history", 2);
  expect(message.body).toBe("Hello");
  expect(await files()).toHaveLength(1);
  await community("report", undefined, {
    message: message.id,
    reason: "Review please",
  });
  await expect(community("reports")).rejects.toThrow();
  await login(3);
  expect(await files()).toHaveLength(0);
  await expect(community("history", 2)).rejects.toThrow();
  await expect(
    community("report", undefined, { message: message.id, reason: "guess" }),
  ).rejects.toThrow();
  expect(
    (await db.query("select * from public.hive_alerts")).rows,
  ).toHaveLength(0);
  await login(1);
  await community("block", 2);
  expect(await files()).toHaveLength(0);
  await login(2);
  await expect(community("send", 1, { body: "blocked" })).rejects.toThrow();
  await expect(community("request", 1)).rejects.toThrow();
  await login(1);
  await community("unblock", 2);
  await expect(community("history", 2)).rejects.toThrow();
  await community("request", 2);
  await login(2);
  await community("decline", 1);
  await login(1);
  await expect(community("request", 2)).rejects.toThrow();
});
it("redacts anonymous authors, including follow-ups, and restricts moderation", async () => {
  await login(1);
  const draft = {
    action: "publish",
    anonymous: true,
    course: user(7),
    kind: "question",
    topic: "MLE",
    title: "Anonymous topic",
    body: "Example",
  };
  const { id: post } = await board(draft);
  await board({ action: "reply", post, body: "More detail" });
  await login(2);
  const rows = await board({ action: "feed", q: "Anonymous topic" });
  const replies = await board({ action: "replies", post });
  expect(rows[0].writer).toBe("Anonymous asker");
  expect(replies[0].writer).toBe("Anonymous asker");
  expect(JSON.stringify([rows, replies])).not.toContain(user(1));
  await community("report", undefined, { post, reason: "Check this question" });
  await db.exec(
    `reset role;insert into auth.users values ('${user(4)}'::uuid,'four@north.test',now()) on conflict(id) do update set email=excluded.email;`,
  );
  await login(4);
  await db.exec("select public.join_campus()");
  expect((await community("inbox")).alerts).toHaveLength(0);
  await expect(community("history", 1)).rejects.toThrow();
  await db.exec(
    `reset role;update hive.members set role='moderator' where id='${user(4)}'`,
  );
  await login(4);
  const reports = await community("reports");
  const report = reports.find((r: any) => r.reason === "Check this question");
  expect(report.subject).toBe(user(1));
  await community("resolve", undefined, { report: report.id });
  await expect(
    community("suspend", undefined, { report: report.id }),
  ).rejects.toThrow();
});
it("enforces transactional rate limits for successful actions", async () => {
  await login(1);
  await db.exec("reset role;begin;select hive.charge('example',1)");
  await expect(db.exec("select hive.charge('example',1)")).rejects.toThrow(
    "Slow down",
  );
  await db.exec("rollback");
});
async function academic(action: string, data: object = {}) {
  return (
    await db.query<{ v: any }>("select public.academic($1) v", [
      JSON.stringify({ action, ...data }),
    ])
  ).rows[0].v;
}
it("keeps revision progress private and earlier syllabi discoverable", async () => {
  const course = user(7);
  await login(1);
  await academic("progress", { course, topic: "MLE", enabled: true });
  expect((await academic("study", { course })).done).toEqual(["MLE"]);
  await login(2);
  expect((await academic("study", { course })).done).toEqual([]);
  await db.exec(
    `reset role;update hive.courses set topics=array['MLE','PCA'] where id='${course}'`,
  );
  await login(1);
  expect(
    (await academic("study", { course })).versions.map((v: any) => v.topics),
  ).toEqual([["MLE", "PCA"], ["MLE"]]);
  await login(3);
  await expect(academic("candidates", { course })).rejects.toThrow();
  await expect(academic("study", { course })).rejects.toThrow();
});
it("isolates PDF notes, validates anchors and enforces versioned editing", async () => {
  await login(1);
  const attachment = user(8) + "/" + user(1) + "/" + user(5) + ".pdf";
  await db.query("insert into storage.objects values('course-files',$1)", [
    attachment,
  ]);
  const { id: post } = await board({
    action: "publish",
    course: user(7),
    kind: "note",
    title: "Source",
    body: "Original",
    topic: "MLE",
    attachment,
  });
  const anchor = {
    post,
    page: 1,
    x: 100,
    y: 100,
    w: 200,
    h: 400,
    body: "Proof?",
    private: true,
  };
  await academic("annotate", anchor);
  await academic("annotate", { ...anchor, private: false });
  await expect(academic("annotate", { ...anchor, w: 9999 })).rejects.toThrow();
  const pins = await academic("pins", anchor);
  expect(pins.length).toBe(2);
  await academic("edit", { post, version: 1, body: "Changed" });
  await expect(
    academic("edit", { post, version: 1, body: "Lost" }),
  ).rejects.toThrow();
  await login(2);
  expect((await academic("preview", { post })).body).toBe("Changed");
  expect((await academic("history", { post })).edits[0].body).toBe("Original");
  await expect(
    academic("edit", { post, version: 2, body: "Rejected" }),
  ).rejects.toThrow();
  expect((await academic("pins", anchor)).length).toBe(1);
  await expect(
    academic("respond", { ...anchor, parent: pins[0].id }),
  ).rejects.toThrow();
  await academic("respond", { ...anchor, parent: pins[1].id });
  expect((await academic("pins", anchor)).length).toBe(2);
  await login(3);
  await expect(academic("pins", anchor)).rejects.toThrow();
  await expect(academic("history", { post })).rejects.toThrow();
});
it("restricts endorsements to staff and keeps them separate from acceptance", async () => {
  await login(1);
  const { id: post } = await board({
    action: "publish",
    course: user(7),
    topic: "MLE",
    kind: "question",
    title: "MLE",
    body: "Question",
  });
  await board({ action: "reply", post, body: "Answer" });
  const reply = (await board({ action: "replies", post }))[0].id;
  await login(2);
  await expect(
    academic("endorse", { post, reply, enabled: true }),
  ).rejects.toThrow();
  await db.exec(
    `reset role;update hive.members set role='ta' where id='${user(2)}'`,
  );
  await login(2);
  await academic("endorse", { post, reply, enabled: true });
  expect(await academic("badges", { post })).toEqual([reply]);
  await expect(board({ action: "accept", reply, post })).rejects.toThrow();
});
it.each(["mentor", "project"])(
  "limits %s requests to peers and decisions to owners",
  async (kind) => {
    await login(1);
    await academic("list", { kind, title: "Test", details: "Friday" });
    const listing = (await academic("directory")).find(
      (l: any) => l.kind === kind,
    ).id;
    await login(3);
    expect(await academic("directory")).toEqual([]);
    await expect(academic("apply", { listing })).rejects.toThrow();
    await login(2);
    await academic("apply", { listing });
    const decision = { listing, applicant: user(2), status: "accepted" };
    await expect(academic("decide", decision)).rejects.toThrow();
    await login(1);
    await academic("decide", decision);
    await academic("availability", { listing, enabled: false });
    await login(2);
    expect(
      (await academic("directory")).find((l: any) => l.id === listing).status,
    ).toBe("accepted");
  },
);

async function collaborate(action: string, data: object) {
  return (
    await db.query<{ v: any }>("select public.collaboration($1) v", [
      JSON.stringify({ action, ...data }),
    ])
  ).rows[0].v;
}
it("limits collaboration to an accepted pair, deduplicates retries and revokes blocked access", async () => {
  await db.exec("reset role");
  for (const id of [10, 11, 12]) {
    const uid = "00000000-0000-4000-8000-0000000000" + id;
    await db.query("insert into auth.users values ($1,$2,now())", [
      uid,
      id + "@north.test",
    ]);
    await db.exec(
      `set role authenticated;set request.jwt.claim.sub='${uid}';select public.join_campus();reset role`,
    );
  }
  const switchTo = async (id: number) =>
    db.exec(
      `reset role;set role authenticated;set request.jwt.claim.sub='00000000-0000-4000-8000-0000000000${id}'`,
    );
  await switchTo(10);
  const { id: post } = await board({
    action: "publish",
    kind: "question",
    course: user(7),
    topic: "MLE",
    title: "Room test",
    body: "Explain",
  });
  const peer = "00000000-0000-4000-8000-000000000011";
  const author = "00000000-0000-4000-8000-000000000010";
  await community("request", undefined, { peer });
  await expect(collaborate("open", { post, peer })).rejects.toThrow();
  await switchTo(11);
  await community("accept", undefined, { peer: author });
  const { id: room } = await collaborate("open", { peer: author, post });
  const update = { room, nonce: user(7), delta: "AQID" };
  await collaborate("push", update);
  await collaborate("push", update);
  await switchTo(10);
  expect((await collaborate("open", { peer, post })).id).toBe(room);
  const rows = await collaborate("pull", { room });
  expect(rows).toHaveLength(1);
  await collaborate("push", { ...update, delta: "BAUG" });
  expect(
    (await collaborate("pull", { room, after: rows[0].seq }))[0].delta,
  ).toBe("BAUG");
  expect(
    (await db.query("select * from public.room_signals")).rows,
  ).toHaveLength(1);
  for (const outsider of [12, 3]) {
    if (outsider === 3) await login(3);
    else await switchTo(12);
    expect(await collaborate("list", {})).toEqual([]);
    expect(
      (await db.query("select * from public.room_signals")).rows,
    ).toHaveLength(0);
    await expect(collaborate("pull", { room })).rejects.toThrow();
    await expect(collaborate("push", update)).rejects.toThrow();
  }
  await switchTo(10);
  await community("block", undefined, { peer });
  await switchTo(11);
  await expect(collaborate("pull", { room })).rejects.toThrow();
  expect(await collaborate("list", {})).toEqual([]);
});
