import Appearance from "./Appearance";
import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { createClient } from "@supabase/supabase-js";
import {
  ArrowUpRight,
  ArrowRight,
  GraduationCap,
  Hexagon,
  LogOut,
  Check,
  Pencil,
  BookOpen,
  Users,
  MessagesSquare,
} from "lucide-react";
import art from "../../../docs/assets/campushive.webp";
import "./style.css";
import { lazy, Suspense } from "react";
const Community = lazy(() => import("./Community"));
const Opportunities = lazy(() => import("./Opportunities"));
import type { Post } from "./demo";
const Rooms = lazy(() => import("./Rooms"));
const Board = lazy(() => import("./Board"));

const {
  VITE_SUPABASE_URL: url,
  VITE_SUPABASE_PUBLISHABLE_KEY: key,
  VITE_API_URL: api,
} = import.meta.env;
const client =
  url && key && api
    ? createClient(url, key, { auth: { flowType: "pkce" } })
    : null;
const sample = {
  id: "demo",
  institution: "Lakeside Institute of Technology",
  role: "student",
  name: "Aditi Rao",
  programme: "M.Tech",
  department: "Computational and Data Science",
  batch: "2026",
  bio: "I like turning tricky derivations into visual explanations. Currently exploring probabilistic models.",
  interests: "Machine learning, Algorithms, Python",
};
type Profile = typeof sample;
const fields = {
  name: ["Display name", 60],
  programme: ["Programme", 80],
  department: ["Department", 100],
  batch: ["Joining year", 4],
  bio: ["About me", 400],
  interests: ["Interests (comma separated)", 160],
} as const;
async function request(path: string, method = "GET", body?: object) {
  const session = await client?.auth.getSession();
  if (!session?.data.session) throw Error("Sign in to continue.");
  const response = await fetch(api + "/api/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + session.data.session.access_token,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok)
    throw Object.assign(Error(data.error || "Unable to reach your campus."), {
      status: response.status,
    });
  return data;
}

function App() {
  const [person, setPerson] = useState<Profile | null>(null);
  const [busy, setBusy] = useState(Boolean(client));
  const [error, setError] = useState("");
  const [signed, setSigned] = useState(false);
  const [tab, change] = useState("profile");
  const [source, setSource] = useState<Post | null>(null);
  const [dirty, unsaved] = useState(false);
  function setTab(name: string) {
    if (
      dirty &&
      !confirm("Room edits are still unsynced. Leave and discard them?")
    )
      return false;
    unsaved(false);
    change(name);
    return true;
  }
  const demo = person?.id === "demo";
  useEffect(() => {
    if (!client) return;
    let generation = 0;
    let currentUser: string | undefined;
    const { data } = client.auth.onAuthStateChange((event, session) => {
      // Ignore repeated sign-in notifications when a tab regains focus.
      if (
        session &&
        currentUser === session.user.id &&
        (event === "SIGNED_IN" || event === "TOKEN_REFRESHED")
      )
        return;
      currentUser = session?.user.id;
      const cycle = ++generation;
      setSigned(Boolean(session));
      setSource(null);
      unsaved(false);
      change("profile");
      setPerson(null);
      setBusy(Boolean(session));
      if (!session) return;
      // Wait for Supabase's auth callback to release its session lock.
      setTimeout(async () => {
        if (cycle !== generation) return;
        try {
          await request("join", "POST");
          const profile = await request("me");
          if (cycle === generation) {
            setPerson(profile);
            setError("");
          }
        } catch (e) {
          if (cycle === generation) setError((e as Error).message);
        } finally {
          if (cycle === generation) setBusy(false);
        }
      }, 0);
    });
    return () => {
      generation++;
      data.subscription.unsubscribe();
    };
  }, []);
  async function signIn() {
    if (!client) return;
    setBusy(true);
    const { error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    if (error) {
      setBusy(false);
      setError(error.message);
    }
  }
  async function leave() {
    if (!setTab("profile")) return;
    setSource(null);
    if (!demo && client) {
      const { error } = await client.auth.signOut({ scope: "local" });
      if (error) {
        setError(error.message);
        return;
      }
    }
    setPerson(null);
    setError("");
    setSigned(false);
  }
  return (
    <>
      <header>
        <strong>
          <Hexagon fill="#ffb62e" strokeWidth={2.6} /> CampusHive
        </strong>
        <Appearance />
        {person || signed ? (
          <button className="plain" onClick={leave}>
            <LogOut size={16} />
            {demo ? "Exit demo" : "Sign out"}
          </button>
        ) : (
          <span>Student portal</span>
        )}
      </header>
      <main>
        {error && <p role="alert">{error}</p>}
        {busy ? (
          <p role="status">Checking your campus membership…</p>
        ) : person ? (
          <>
            <nav className="actions" style={{ marginBottom: 24 }}>
              <button
                className={tab === "board" ? "" : "plain"}
                onClick={() => setTab("board")}
              >
                Course feed
              </button>
              <button
                className={tab === "profile" ? "" : "plain"}
                onClick={() => setTab("profile")}
              >
                Profile
              </button>
              <button
                className={tab === "inbox" ? "" : "plain"}
                onClick={() => setTab("inbox")}
              >
                Inbox
              </button>
              <button
                className={tab === "teams" ? "" : "plain"}
                onClick={() => setTab("teams")}
              >
                Mentors & teams
              </button>
              <button
                className={tab === "rooms" ? "" : "plain"}
                onClick={() => setTab("rooms")}
              >
                Rooms
              </button>
            </nav>
            {tab === "rooms" ? (
              <Suspense fallback={<p>Loading rooms…</p>}>
                <Rooms
                  user={person}
                  source={source}
                  dirty={unsaved}
                  request={request}
                  client={client}
                />
              </Suspense>
            ) : tab === "teams" ? (
              <Suspense fallback={<p>Loading directory…</p>}>
                <Opportunities
                  key={person.id}
                  user={person}
                  request={request}
                  client={client}
                />
              </Suspense>
            ) : tab === "inbox" ? (
              <Suspense fallback={<p>Opening inbox…</p>}>
                <Community
                  key={person.id}
                  user={person}
                  request={request}
                  client={client}
                />
              </Suspense>
            ) : tab === "board" ? (
              <Suspense fallback={<p>Opening courses…</p>}>
                <Board
                  openRoom={(p) => {
                    setSource(p);
                    setTab("rooms");
                  }}
                  key={person.id}
                  user={person}
                  request={request}
                  client={client}
                />
              </Suspense>
            ) : (
              <Editor
                key={person.id}
                person={person}
                onChange={setPerson}
                demo={demo}
              />
            )}
          </>
        ) : !signed ? (
          <>
            <section className="hero">
              <div>
                <small>CampusHive · Student access</small>
                <h1>
                  Knowledge that stays <em>beyond graduation.</em>
                </h1>
                <p>
                  A home for your course questions, notes and explanations,
                  shared across batches.
                </p>
                <div className="actions">
                  {client && (
                    <button onClick={signIn}>
                      Sign in with Google <ArrowRight size={17} />
                    </button>
                  )}
                  <button
                    className={client ? "plain" : ""}
                    onClick={() =>
                      setPerson(
                        JSON.parse(sessionStorage.getItem("demo") || "null") ||
                          sample,
                      )
                    }
                  >
                    Explore demo <ArrowUpRight size={18} />
                  </button>
                </div>
                <p className="hint">
                  {client
                    ? "Use your verified institutional Google account."
                    : "Local preview · Campus sign-in is not configured."}
                </p>
              </div>
              <img
                src={art}
                alt="Students discussing a solved course question"
              />
            </section>
            <small>Campus tools</small>
            <section className="road">
              {(
                [
                  [
                    BookOpen,
                    "Course hubs",
                    "Notes and questions by syllabus topic.",
                  ],
                  [
                    MessagesSquare,
                    "Course Q&A",
                    "Ask a question and accept an answer.",
                  ],
                  [Users, "Saved posts", "Bookmark explanations for revision."],
                ] as const
              ).map(([Icon, title, copy]) => (
                <article key={title}>
                  <Icon />
                  <h3>{title}</h3>
                  <p>{copy}</p>
                </article>
              ))}
            </section>
          </>
        ) : (
          <button onClick={() => location.reload()}>
            Retry membership check
          </button>
        )}
      </main>
    </>
  );
}

function Editor({
  person,
  onChange,
  demo,
}: {
  person: Profile;
  onChange: (p: Profile) => void;
  demo: boolean;
}) {
  const [draft, setDraft] = useState(person);
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const keys = Object.keys(fields) as (keyof typeof fields)[];
  const dirty = keys.some((k) => draft[k] !== person[k]);
  return (
    <>
      <small>
        {demo ? "Demo · Fictional data · Saves in this tab" : "Campus account"}
      </small>
      <h2>My profile</h2>
      <section className="grid">
        <article className="preview">
          <div className="avatar">
            {draft.name
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((s) => s[0])
              .join("")
              .toUpperCase() || "?"}
          </div>
          <h3>{draft.name || "Your name"}</h3>
          <span className="badge">{person.role}</span>
          <p>
            <GraduationCap size={19} /> {person.institution}
          </p>
          <p>
            {[draft.programme, draft.department, draft.batch]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p>{draft.bio}</p>
          {draft.interests
            .split(",")
            .filter((s) => s.trim())
            .map((s, i) => (
              <span key={i} className="tag">
                {s.trim()}
              </span>
            ))}
        </article>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!draft.name.trim()) {
              setStatus("Enter a display name.");
              return;
            }
            setSaving(true);
            try {
              const values = Object.fromEntries(
                keys.map((k) => [k, draft[k].trim()]),
              );
              const result = demo
                ? { ...person, ...values }
                : await request("me", "PUT", values);
              if (demo) sessionStorage.setItem("demo", JSON.stringify(result));
              onChange(result);
              setDraft(result);
              setStatus("Profile saved");
            } catch (e) {
              setStatus((e as Error).message);
            } finally {
              setSaving(false);
            }
          }}
        >
          <h3>
            <Pencil size={18} /> Edit profile
          </h3>
          <p className="hint">
            These details are visible to members of your institution.
          </p>
          <fieldset disabled={saving}>
            {keys.map((k) => {
              const props = {
                value: draft[k],
                maxLength: fields[k][1],
                onChange: (
                  e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
                ) => {
                  setDraft({ ...draft, [k]: e.target.value });
                  setStatus("");
                },
              };
              return (
                <label key={k}>
                  {fields[k][0]}
                  {k === "bio" ? (
                    <textarea rows={4} {...props} />
                  ) : (
                    <input
                      required={k === "name"}
                      pattern={k === "batch" ? "[0-9]{4}" : undefined}
                      {...props}
                    />
                  )}
                </label>
              );
            })}
          </fieldset>
          <div className="actions">
            <button disabled={!dirty || saving}>
              <Check size={18} />
              {saving ? "Saving…" : "Save changes"}
            </button>
            <button
              type="button"
              disabled={!dirty || saving}
              className="plain"
              onClick={() => {
                setDraft(person);
                setStatus("");
              }}
            >
              Discard
            </button>
            <span role="status">{status}</span>
          </div>
        </form>
      </section>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js")
      .catch(() => console.warn("Offline mode unavailable"));
  });
}
