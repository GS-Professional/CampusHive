import { useEffect, useState } from "react";
import { Rich } from "./Rich";
import type { Props } from "./Board";
import "./board.css";
import { files } from "./files";
import Report from "./Report";
import "./community.css";

type Peer = { id: string; name: string; department: string; state: string };
type Alert = { id: string; label: string; seen: boolean };
type Chat = {
  id: string;
  sender: string;
  body: string;
  attachment?: string;
  created: string;
};
type Case = { id: string; subject: string; reason: string; evidence: string };
type Inbox = { people: Peer[]; alerts: Alert[] };
type Local = Inbox & { messages: Record<string, Chat[]> };
const seed: Local = {
  people: [
    {
      id: "maya",
      name: "Maya Sen",
      department: "Computer Science",
      state: "incoming",
    },
    {
      id: "nik",
      name: "Nikhil Roy",
      department: "Data Science",
      state: "available",
    },
  ],
  alerts: [{ id: "a", label: "New chat request", seen: false }],
  messages: { maya: [], nik: [] },
};
function local(
  action: string,
  peer: string,
  body: string,
  attachment?: string,
) {
  const data: Local =
    JSON.parse(sessionStorage.getItem("hive.inbox") || "null") ??
    structuredClone(seed);
  const person = data.people.find((p) => p.id === peer);
  if (action === "inbox") return data;
  if (action === "history") return data.messages[peer];
  if (action === "seen") data.alerts.forEach((a) => (a.seen = true));
  if (person) {
    const states: Record<string, string> = {
      accept: "accepted",
      decline: "available",
      request: "sent",
      block: "blocked",
      unblock: "available",
    };
    if (states[action]) person.state = states[action];
    if (action === "send" && person.state === "accepted")
      data.messages[peer].push({
        id: crypto.randomUUID(),
        sender: "demo",
        body,
        attachment,
        created: new Date().toISOString(),
      });
  }
  sessionStorage.setItem("hive.inbox", JSON.stringify(data));
}
export default function Community({
  user,
  request,
  client,
}: Props & { user: { role: string } }) {
  const demo = user.id === "demo";
  const moderator = user.role === "moderator" && !demo;
  const [inbox, setInbox] = useState<Inbox>({ people: [], alerts: [] });
  const [selected, select] = useState("");
  const [messages, setMessages] = useState<Chat[]>([]);
  const [reports, setReports] = useState<Case[]>([]);
  const [error, fail] = useState("");
  const [busy, lock] = useState(false);
  const [version, bump] = useState(0);
  const [query, search] = useState("");
  const [offset, page] = useState(0);
  const peer = inbox.people.find((p) => p.id === selected);
  const { upload, download } = files(client, demo, true, user.id, fail);
  async function call<T>(
    action: string,
    params: Record<string, string | number | undefined> = {},
  ): Promise<T> {
    return (
      demo
        ? local(
            action,
            selected,
            String(params.body || ""),
            params.attachment as string | undefined,
          )
        : await request("community", "POST", {
            action,
            peer: selected || undefined,
            ...params,
          })
    ) as T;
  }
  useEffect(() => {
    if (!client || demo) return;
    const sync = () => bump((n) => n + 1);
    const channel = client
      .channel("alerts-" + user.id)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "hive_alerts",
          filter: "recipient=eq." + user.id,
        },
        sync,
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") sync();
      });
    const timer = setInterval(sync, 30000);
    window.addEventListener("online", sync);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", sync);
      void client.removeChannel(channel);
    };
  }, [client, user.id]);
  useEffect(() => {
    let active = true;
    async function load() {
      const data = await call<Inbox>("inbox");
      if (!active) return;
      setInbox(data);
      const chat = data.people.find((p) => p.id === selected);
      const history =
        chat?.state === "accepted"
          ? await call<Chat[]>("history", { offset })
          : [];
      if (active) setMessages(history);
      if (moderator) {
        const rows = await call<Case[]>("reports");
        if (active) setReports(rows);
      }
    }
    load().catch((e) => {
      if (active) {
        setInbox({ people: [], alerts: [] });
        setMessages([]);
        setReports([]);
        fail(e.message);
      }
    });
    return () => {
      active = false;
    };
  }, [version, selected, offset]);
  async function act(
    action: string,
    extra: Record<string, string> = {},
    form?: HTMLFormElement,
  ) {
    lock(true);
    fail("");
    try {
      const file = form ? (new FormData(form).get("attachment") as File) : null;
      const attachment = file?.size ? await upload(file) : undefined;
      await call(action, { ...extra, attachment });
      form?.reset();
      page(0);
      bump((n) => n + 1);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const unread = inbox.alerts.filter((a) => !a.seen);
  return (
    <section className="community">
      <div className="actions">
        <h2>Inbox</h2>
        <span className="tag">{unread.length} unread</span>
        <button
          className="plain"
          onClick={() => {
            fail("");
            bump((n) => n + 1);
          }}
        >
          Refresh
        </button>
      </div>
      {demo && (
        <p>
          Demo · Accept Maya’s request to try messaging. No messages leave this
          tab.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <details>
        <summary>Notifications</summary>
        {inbox.alerts.map((a) => (
          <p key={a.id}>
            {!a.seen && "● "}
            {a.label}
          </p>
        ))}
        {!!unread.length && (
          <button disabled={busy} onClick={() => act("seen")}>
            Mark all read
          </button>
        )}
      </details>
      {moderator && (
        <details>
          <summary>Moderation queue ({reports.length})</summary>
          {reports.map((r) => (
            <article key={r.id}>
              <strong>{r.reason}</strong>
              <p>Reported account · {r.subject}</p>
              <blockquote>{r.evidence}</blockquote>
              <div className="actions">
                <button
                  disabled={busy}
                  onClick={() => act("resolve", { report: r.id })}
                >
                  Resolve
                </button>
                <button
                  disabled={busy}
                  onClick={() => {
                    if (confirm("Suspend this student’s campus access?"))
                      act("suspend", { report: r.id });
                  }}
                >
                  Suspend student
                </button>
              </div>
            </article>
          ))}
        </details>
      )}
      <div className="columns">
        <aside>
          <label>
            Campus directory
            <input
              type="search"
              placeholder="Find a classmate"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          {inbox.people
            .filter((p) =>
              (p.name + " " + p.department)
                .toLowerCase()
                .includes(query.toLowerCase()),
            )
            .map((p) => (
              <button
                key={p.id}
                disabled={busy}
                className={selected === p.id ? "" : "plain"}
                onClick={() => {
                  setMessages([]);
                  select(p.id);
                  page(0);
                  fail("");
                  if (selected === p.id) bump((n) => n + 1);
                }}
              >
                {p.name}
                <span>
                  {p.department} · {p.state}
                </span>
              </button>
            ))}
        </aside>
        <article key={selected}>
          {peer ? (
            <>
              <div className="actions">
                <h3>{peer.name}</h3>
                <button
                  className="plain"
                  disabled={busy}
                  onClick={() =>
                    act(peer.state === "blocked" ? "unblock" : "block")
                  }
                >
                  {peer.state === "blocked" ? "Unblock" : "Block"}
                </button>
              </div>
              {peer.state === "incoming" && (
                <div className="actions">
                  <button disabled={busy} onClick={() => act("accept")}>
                    Accept request
                  </button>
                  <button
                    disabled={busy}
                    className="plain"
                    onClick={() => act("decline")}
                  >
                    Decline
                  </button>
                </div>
              )}
              {peer.state === "available" && (
                <button disabled={busy} onClick={() => act("request")}>
                  Request chat
                </button>
              )}
              {peer.state === "sent" && <p>Waiting for approval.</p>}
              {peer.state === "declined" && <p>Chat unavailable.</p>}
              {peer.state === "blocked" && (
                <p>
                  Contact blocked. Unblocking requires a new request before
                  messaging resumes.
                </p>
              )}
              {peer.state === "accepted" && (
                <>
                  <div className="actions">
                    {messages.length === 100 && !demo && (
                      <button onClick={() => page(offset + 100)}>Older</button>
                    )}
                    {offset > 0 && (
                      <button onClick={() => page(offset - 100)}>Newer</button>
                    )}
                  </div>
                  <div className="history">
                    {messages
                      .slice()
                      .reverse()
                      .map((m) => (
                        <div
                          className={m.sender === user.id ? "mine" : "theirs"}
                          key={m.id}
                        >
                          <strong>
                            {m.sender === user.id ? "You" : peer.name}
                          </strong>{" "}
                          · {new Date(m.created).toLocaleString()}
                          <Rich text={m.body} />
                          {m.attachment && (
                            <button
                              className="plain"
                              onClick={() => download(m.attachment!)}
                            >
                              Download attachment
                            </button>
                          )}
                          {m.sender !== user.id && (
                            <Report
                              demo={demo}
                              request={request}
                              target={{ message: m.id }}
                            />
                          )}
                        </div>
                      ))}
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const body = String(
                        new FormData(e.currentTarget).get("body"),
                      ).trim();
                      if (body) act("send", { body }, e.currentTarget);
                    }}
                  >
                    <label>
                      Private message
                      <textarea
                        name="body"
                        required
                        maxLength={6000}
                        placeholder="Markdown and $LaTeX$ supported"
                      />
                    </label>
                    <label>
                      Attach PDF, PNG or JPEG · {demo ? 1 : 5} MiB
                      <input
                        type="file"
                        name="attachment"
                        accept="application/pdf,image/png,image/jpeg"
                      />
                    </label>
                    <button disabled={busy}>Send message</button>
                  </form>
                </>
              )}
            </>
          ) : (
            <p>
              Choose a classmate to review a request or start a conversation.
            </p>
          )}
        </article>
      </div>
    </section>
  );
}
