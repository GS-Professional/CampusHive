import { files } from "./files";
import Report from "./Report";
import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import Markdown from "react-markdown";
import gfm from "remark-gfm";
import math from "remark-math";
import katex from "rehype-katex";
import "katex/dist/katex.min.css";
import {
  Bookmark,
  ArrowBigUp,
  MessagesSquare,
  Paperclip,
  Check,
  Plus,
} from "lucide-react";
import {
  localBoard,
  type Course,
  type Reply,
  type Post,
  type Command,
} from "./demo";
import "./board.css";

export function Rich({ text }: { text: string }) {
  return (
    <div className="rich">
      <Markdown
        skipHtml
        remarkPlugins={[gfm, math]}
        rehypePlugins={[[katex, { trust: false, maxSize: 12, maxExpand: 500 }]]}
        components={{
          img: () => null,
          a: (props) => (
            <a href={props.href} rel="noreferrer" target="_blank">
              {props.children}
            </a>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  );
}
function Message({ label }: { label: string }) {
  const [body, setBody] = useState("");
  const [preview, setPreview] = useState(false);
  return (
    <>
      <label>
        {label}
        <textarea
          required
          rows={4}
          maxLength={12000}
          name="body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Markdown, code and $LaTeX$ supported"
        />
      </label>
      <button
        type="button"
        className="plain"
        onClick={() => setPreview(!preview)}
      >
        {preview ? "Hide preview" : "Preview"}
      </button>
      {preview && <Rich text={body} />}
    </>
  );
}
export type Props = {
  user: { id: string; name: string; campus?: string; institution: string };
  client: SupabaseClient | null;
  request: (path: string, method: string, body: object) => Promise<unknown>;
};
export default function Board({ user, client, request }: Props) {
  const demo = user.id === "demo";
  const [courses, setCourses] = useState<Course[]>([]);
  const [course, choose] = useState("");
  const [topic, setTopic] = useState("");
  const [filter, setFilter] = useState("all");
  const [q, search] = useState("");
  const [offset, page] = useState(0);
  const [posts, setPosts] = useState<Post[]>([]);
  const [thread, open] = useState("");
  const [replies, setReplies] = useState<Reply[]>([]);
  const [writing, write] = useState(false);
  const [pending, lock] = useState(false);
  const [loading, load] = useState(true);
  const [error, fail] = useState("");
  const [revision, refresh] = useState(0);
  const selected = courses.find((c) => c.id === course);
  const { upload, download } = files(
    client,
    demo,
    false,
    user.campus + "/" + user.id,
    fail,
  );
  const [anonymous, mask] = useState(false);
  const [kind, setKind] = useState("question");
  async function run<T>(cmd: Command): Promise<T> {
    return (
      demo ? localBoard(cmd, user.name) : await request("board", "POST", cmd)
    ) as T;
  }
  useEffect(() => {
    let active = true;
    run<Course[]>({ action: "courses" })
      .then((rows) => {
        if (active) setCourses(rows);
      })
      .catch((e) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    load(true);
    const timer = setTimeout(() => {
      run<Post[]>({
        action: "feed",
        course: course || undefined,
        topic: topic || undefined,
        filter,
        q: q.trim(),
        offset,
      })
        .then((rows) => {
          if (active) setPosts(rows);
        })
        .catch((e) => {
          if (active) {
            fail(e.message);
            setPosts([]);
          }
        })
        .finally(() => {
          if (active) load(false);
        });
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [course, topic, filter, q, offset, revision]);
  useEffect(() => {
    let active = true;
    if (thread)
      run<Reply[]>({ action: "replies", post: thread })
        .then((rows) => {
          if (active) setReplies(rows);
        })
        .catch((e) => {
          if (active) fail(e.message);
        });
    return () => {
      active = false;
    };
  }, [thread, revision]);
  function reset() {
    page(0);
    open("");
    fail("");
  }
  async function perform(task: () => Promise<void>) {
    lock(true);
    fail("");
    try {
      await task();
      refresh((n) => n + 1);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  function mutate(cmd: Command) {
    return perform(async () => {
      await run(cmd);
    });
  }
  return (
    <section className="board">
      <aside>
        <small>{demo ? "Demo campus" : user.institution}</small>
        <h3>Courses</h3>
        {[{ id: "", title: "All courses", code: "" }, ...courses].map((c) => (
          <button
            key={c.id}
            disabled={pending || (writing && !c.id)}
            className={course === c.id ? "" : "plain"}
            onClick={() => {
              choose(c.id);
              setTopic("");
              reset();
            }}
          >
            {c.code} {c.title}
          </button>
        ))}
      </aside>
      <div className="stream">
        <div className="actions">
          <h2>{selected?.title || "Campus feed"}</h2>
          {courses.length > 0 && (
            <button
              onClick={() => {
                if (!course && !writing) choose(courses[0].id);
                reset();
                write(!writing);
                mask(false);
                setKind("question");
              }}
            >
              {writing ? (
                "Cancel"
              ) : (
                <>
                  <Plus size={18} />
                  New post
                </>
              )}
            </button>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        {writing && selected ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              perform(async () => {
                const file = data.get("file") as File;
                const title = String(data.get("title")).trim(),
                  body = String(data.get("body")).trim();
                if (!title || !body) throw Error("Add a title and message.");
                const attachment =
                  !anonymous && file.size ? await upload(file) : undefined;
                await run({
                  action: "publish",
                  anonymous,
                  kind: String(data.get("kind")),
                  title,
                  body,
                  course,
                  topic: String(data.get("topic")),
                  attachment,
                });
                write(false);
                mask(false);
                setKind("question");
                search("");
                setTopic("");
                setFilter("all");
                reset();
              });
            }}
          >
            <fieldset disabled={pending}>
              <label>
                Course
                <select
                  value={course}
                  onChange={(e) => {
                    choose(e.target.value);
                    setTopic("");
                  }}
                >
                  {courses.map((c) => (
                    <option value={c.id} key={c.id}>
                      {c.code} · {c.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Post type
                <select
                  name="kind"
                  value={kind}
                  onChange={(e) => {
                    setKind(e.target.value);
                    mask(false);
                  }}
                >
                  <option value="question">Question</option>
                  <option value="note">Knowledge post</option>
                </select>
              </label>
              <label>
                Topic
                <select
                  key={course}
                  name="topic"
                  defaultValue={topic || selected.topics[0]}
                >
                  {selected.topics.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label>
                Title
                <input required name="title" maxLength={160} />
              </label>
              <Message label="Message" />
              {kind === "question" && (
                <label>
                  <input
                    style={{ display: "inline", width: "auto" }}
                    type="checkbox"
                    checked={anonymous}
                    onChange={(e) => mask(e.target.checked)}
                  />{" "}
                  Ask anonymously
                </label>
              )}
              {anonymous && (
                <span className="hint">
                  Your name is hidden on this thread, including follow-ups.
                  Moderators can identify reported authors. Leave personal
                  details out of your question. File uploads are disabled.
                </span>
              )}
              <label>
                Attachment · PDF, PNG or JPG up to {demo ? 1 : 5} MiB
                <input
                  type="file"
                  disabled={anonymous}
                  name="file"
                  accept="application/pdf,image/png,image/jpeg"
                />
              </label>
              <button>Publish</button>
            </fieldset>
          </form>
        ) : (
          <>
            <div className="tools">
              <input
                type="search"
                aria-label="Search"
                placeholder="Search posts and answers"
                value={q}
                onChange={(e) => {
                  search(e.target.value);
                  reset();
                }}
              />
              {selected && (
                <select
                  aria-label="Topic"
                  value={topic}
                  onChange={(e) => {
                    setTopic(e.target.value);
                    reset();
                  }}
                >
                  <option value="">All topics</option>
                  {selected.topics.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              )}
              <select
                aria-label="Filter"
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  reset();
                }}
              >
                {Object.entries({
                  all: "All posts",
                  question: "Questions",
                  open: "Unresolved",
                  note: "Knowledge",
                  saved: "Saved",
                }).map(([k, v]) => (
                  <option value={k} key={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            {loading ? (
              <p>Loading posts…</p>
            ) : (
              !posts.length &&
              !error && (
                <p>
                  {courses.length
                    ? "No matching posts."
                    : "No courses available yet."}
                </p>
              )
            )}
            {posts.map((t) => (
              <article key={t.id}>
                <span className="tag">
                  {courses.find((c) => c.id === t.course)?.code} · {t.topic}
                </span>
                <span className="badge">
                  {t.accepted
                    ? "Solved"
                    : t.kind === "note"
                      ? "Knowledge"
                      : "Question"}
                </span>
                <h3>{t.title}</h3>
                <span className="hint">
                  {t.writer} · {new Date(t.created).toLocaleDateString()}
                </span>
                <Rich text={t.body} />
                {t.author !== user.id && (
                  <Report
                    demo={demo}
                    request={request}
                    target={{ post: t.id }}
                  />
                )}
                {t.attachment && (
                  <button
                    className="plain"
                    onClick={() => download(t.attachment!)}
                  >
                    <Paperclip size={16} />
                    Download attachment
                  </button>
                )}
                <div className="actions">
                  <button
                    disabled={pending}
                    className="plain"
                    aria-label="Upvote"
                    aria-pressed={t.voted}
                    onClick={() =>
                      mutate({ action: "vote", post: t.id, enabled: !t.voted })
                    }
                  >
                    <ArrowBigUp />
                    {t.votes}
                  </button>
                  <button
                    className="plain"
                    onClick={() => {
                      setReplies([]);
                      open(thread === t.id ? "" : t.id);
                    }}
                  >
                    <MessagesSquare size={18} />
                    {t.responses} replies
                  </button>
                  <button
                    className="plain"
                    disabled={pending}
                    aria-pressed={t.saved}
                    onClick={() =>
                      mutate({ action: "save", post: t.id, enabled: !t.saved })
                    }
                  >
                    <Bookmark size={16} />
                    {t.saved ? "Saved" : "Save"}
                  </button>
                </div>
                {thread === t.id && (
                  <>
                    {replies.map((r) => (
                      <div className="reply" key={r.id}>
                        <strong>{r.writer}</strong>
                        <Rich text={r.body} />
                        <Report
                          demo={demo}
                          request={request}
                          target={{ reply: r.id }}
                        />
                        {t.accepted === r.id ? (
                          <span className="badge">
                            <Check size={15} /> Accepted answer
                          </span>
                        ) : (
                          t.kind === "question" &&
                          t.author === user.id && (
                            <button
                              disabled={pending}
                              onClick={() =>
                                mutate({
                                  action: "accept",
                                  post: t.id,
                                  reply: r.id,
                                })
                              }
                            >
                              Accept answer
                            </button>
                          )
                        )}
                      </div>
                    ))}
                    <form
                      key={t.responses}
                      onSubmit={(e) => {
                        e.preventDefault();
                        const body = String(
                          new FormData(e.currentTarget).get("body"),
                        ).trim();
                        if (body) mutate({ action: "reply", post: t.id, body });
                        else fail("Enter a reply.");
                      }}
                    >
                      <Message label="Your reply" />
                      <button disabled={pending}>Send reply</button>
                    </form>
                  </>
                )}
              </article>
            ))}
            <div className="actions">
              {offset > 0 && (
                <button onClick={() => page(offset - 20)}>Previous</button>
              )}
              {posts.length === 20 && (
                <button onClick={() => page(offset + 20)}>Next</button>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
