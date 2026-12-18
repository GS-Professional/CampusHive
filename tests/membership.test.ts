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
