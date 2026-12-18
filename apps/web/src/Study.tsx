import { useState, useEffect, useMemo } from "react";
import { Rich } from "./Rich";
import { buildIndex, type Ask, type Candidate, type History } from "./academic";
import type { Course, Post } from "./demo";
import "./study.css";

type StudyData = {
  versions: { topics: string[]; recorded?: string }[];
  done: string[];
  counts: Record<string, number>;
};
export function Study({
  ask,
  course,
  go,
}: {
  ask: Ask;
  course: Course;
  go: (topic: string, filter: string, query?: string) => void;
}) {
  const [data, set] = useState<StudyData>();
  const [edition, change] = useState(0);
  const [busy, lock] = useState(false);
  const [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    ask<StudyData>("study", { course: course.id })
      .then((r) => {
        if (active) set(r);
      })
      .catch((e) => fail(e.message));
    return () => {
      active = false;
    };
  }, [course.id]);
  const topics = data?.versions[edition]?.topics ?? [];
  const done = topics.filter((t) => data?.done.includes(t)).length;
  return (
    <details className="study">
      <summary>
        Exam revision · {done}/{topics.length} topics
      </summary>
      {error && <p role="alert">{error}</p>}
      {data && (
        <>
          <progress max={topics.length || 1} value={done} />
          {data.versions.length > 1 && (
            <select
              aria-label="Syllabus version"
              value={edition}
              onChange={(e) => change(+e.target.value)}
            >
              {data.versions.map((v, i) => (
                <option key={i} value={i}>
                  {i === 0 ? "Current" : "Archive"} ·{" "}
                  {new Date(v.recorded!).toLocaleDateString()} · v
                  {data.versions.length - i}
                </option>
              ))}
            </select>
          )}
          <button className="plain" onClick={() => go("", "note", "[PYQ]")}>
            Previous exam papers
          </button>
          {topics.map((t) => (
            <div className="actions" key={t}>
              <label>
                <input
                  type="checkbox"
                  checked={data.done.includes(t)}
                  disabled={busy}
                  onChange={async (e) => {
                    const enabled = e.target.checked;
                    lock(true);
                    fail("");
                    try {
                      await ask("progress", {
                        course: course.id,
                        topic: t,
                        enabled,
                      });
                      set({
                        ...data,
                        done: enabled
                          ? [...data.done, t]
                          : data.done.filter((x) => x !== t),
                      });
                    } catch (e) {
                      fail((e as Error).message);
                    } finally {
                      lock(false);
                    }
                  }}
                />
                {t}
              </label>
              <button className="plain" onClick={() => go(t, "all")}>
                {data.counts[t] || 0} posts
              </button>
              <button className="plain" onClick={() => go(t, "open")}>
                Unresolved
              </button>
              <button className="plain" onClick={() => go(t, "saved")}>
                Saved
              </button>
            </div>
          ))}
        </>
      )}
    </details>
  );
}

export function Suggestions({
  ask,
  course,
  title,
}: {
  ask: Ask;
  course: string;
  title: string;
}) {
  const [rows, set] = useState<Candidate[]>([]);
  const [detail, show] = useState<{
    body: string;
    answer?: string;
    title: string;
  }>();
  const rank = useMemo(() => buildIndex(rows), [rows]);
  const [error, fail] = useState("");
  useEffect(() => {
    let live = true;
    ask<Candidate[]>("candidates", { course })
      .then((r) => {
        if (live) set(r);
      })
      .catch(() => fail("Suggestions unavailable"));
    return () => {
      live = false;
    };
  }, [course]);
  const matches = rank(title);
  if (!matches.length) return error ? <span>{error}</span> : null;
  return (
    <div className="study">
      <strong>Related questions</strong>
      {matches.map((m) => (
        <button
          key={m.id}
          className="plain"
          type="button"
          onClick={() =>
            ask<{ body: string; answer?: string }>("preview", { post: m.id })
              .then((d) => show({ ...d, title: m.title }))
              .catch((e) => fail(e.message))
          }
        >
          {m.solved ? "✓ " : ""}
          {m.title}
        </button>
      ))}
      {detail && (
        <div>
          <strong>{detail.title}</strong>
          <Rich text={detail.body} />
          {detail.answer && (
            <>
              <strong>Accepted answer</strong>
              <Rich text={detail.answer} />
            </>
          )}
          <button
            type="button"
            className="plain"
            onClick={() => show(undefined)}
          >
            Close preview
          </button>
        </div>
      )}
      {error}
    </div>
  );
}

export function Editions({
  ask,
  post,
  own,
  refresh,
}: {
  ask: Ask;
  post: Post;
  own: boolean;
  refresh: () => void;
}) {
  const [data, set] = useState<History>();
  const [error, fail] = useState("");
  return (
    <details
      className="edits"
      onToggle={(e) => {
        if (e.currentTarget.open)
          ask<History>("history", { post: post.id })
            .then(set)
            .catch((e) => fail(e.message));
      }}
    >
      <summary>{own ? "Edit & history" : "Version history"}</summary>
      {data && (
        <>
          <p>Current version · {data.version}</p>
          {own && (
            <form
              key={data.version}
              onSubmit={async (e) => {
                e.preventDefault();
                const body = String(
                  new FormData(e.currentTarget).get("body"),
                ).trim();
                if (!body) return;
                try {
                  await ask("edit", {
                    post: post.id,
                    version: data.version,
                    body,
                  });
                  set(await ask<History>("history", { post: post.id }));
                  fail("");
                  refresh();
                } catch (e) {
                  fail((e as Error).message);
                }
              }}
            >
              <textarea
                aria-label="Edit content"
                name="body"
                required
                maxLength={12000}
                defaultValue={data.body}
              />
              <button>Save revision</button>
            </form>
          )}
          {data.edits.length === 0 && <p>No previous versions.</p>}
          {data.edits.map((v) => (
            <p key={v.version}>
              <strong>v{v.version}</strong> · {v.body}
            </p>
          ))}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
