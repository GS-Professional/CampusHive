import { lazy, Suspense, useEffect, useState } from "react";
import type { Props } from "./Board";
import { Rich } from "./Rich";
import type { Post } from "./demo";
import "./board.css";
import "./rooms.css";
const Workspace = lazy(() => import("./Workspace"));
type Room = { id: string; name: string; title: string; body: string };
type Peer = { id: string; name: string; state: string };
export default function Rooms({
  source,
  dirty,
  ...props
}: Props & { source: Post | null; dirty: (v: boolean) => void }) {
  const { request, user } = props;
  const demo = user.id === "demo";
  const [rooms, setRooms] = useState<Room[]>([]);
  const [contacts, setContacts] = useState<Peer[]>([]);
  const [selected, select] = useState("");
  const [error, fail] = useState("");
  const [pending, lock] = useState(false);
  const [changed, warn] = useState(false);
  const [version, reload] = useState(0);
  useEffect(() => {
    let active = true;
    async function load() {
      const data = demo
        ? JSON.parse(sessionStorage.getItem("hive.inbox") || '{"people":[]}')
        : await request("community", "POST", { action: "inbox" });
      const peers: Peer[] = data.people.filter(
        (p: Peer) => p.state === "accepted",
      );
      const rows: Room[] = demo
        ? JSON.parse(sessionStorage.getItem("hive.rooms") || "[]").filter(
            (r: Room) => peers.some((p) => r.id.startsWith(p.id + ":")),
          )
        : await request("rooms", "POST", { action: "list" });
      if (active) {
        setContacts(peers);
        setRooms(rows);
        fail("");
      }
    }
    load().catch((e) => {
      if (active) fail(e.message);
    });
    return () => {
      active = false;
    };
  }, [version]);
  const current = rooms.find((r) => r.id === selected);
  async function open(peer: Peer) {
    if (!source) return;
    lock(true);
    try {
      const id = demo
        ? peer.id + ":" + source.id
        : (
            (await request("rooms", "POST", {
              action: "open",
              peer: peer.id,
              post: source.id,
            })) as { id: string }
          ).id;
      const next = [
        { id, name: peer.name, title: source.title, body: source.body },
        ...rooms.filter((r) => r.id !== id),
      ];
      if (demo) sessionStorage.setItem("hive.rooms", JSON.stringify(next));
      setRooms(next);
      select(id);
      fail("");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <section className="rooms">
      <small>
        {demo ? "Demo · Only this browser tab" : "Private · Two participants"}
      </small>
      <div className="actions">
        <h2>Doubt rooms</h2>
        {current ? (
          <button
            disabled={changed}
            className="plain"
            onClick={() => select("")}
          >
            All rooms
          </button>
        ) : (
          <button className="plain" onClick={() => reload((n) => n + 1)}>
            Refresh rooms
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {current ? (
        <>
          <article>
            <span className="badge">With {current.name}</span>
            <h3>{current.title}</h3>
            <Rich text={current.body} />
          </article>
          <Suspense fallback={<p>Opening workspace…</p>}>
            <Workspace
              key={current.id}
              {...props}
              room={current.id}
              dirty={(v) => {
                warn(v);
                dirty(v);
              }}
            />
          </Suspense>
        </>
      ) : (
        <>
          {source ? (
            <article>
              <h3>{source.title}</h3>
              <p>
                Choose a chat contact to share the code editor and whiteboard.
                Opening a room identifies you to your partner, even on an
                anonymous question.
              </p>
              {!contacts.length && (
                <p>Accept a chat request in Inbox first, then return here.</p>
              )}
              <div className="actions">
                {contacts.map((peer) => (
                  <button
                    key={peer.id}
                    disabled={pending}
                    onClick={() => open(peer)}
                  >
                    Open with {peer.name}
                  </button>
                ))}
              </div>
            </article>
          ) : (
            <p>
              Choose <strong>Start doubt room</strong> on a course question to
              work with an accepted chat contact.
            </p>
          )}
          <h3>Your workspaces</h3>
          {rooms.length === 0 && <p>No shared workspaces yet.</p>}
          {rooms.map((r) => (
            <button key={r.id} className="plain" onClick={() => select(r.id)}>
              {r.title} · {r.name}
            </button>
          ))}
        </>
      )}
    </section>
  );
}
