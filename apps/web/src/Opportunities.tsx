import { useEffect, useState } from "react";
import { academic, type Listing } from "./academic";
import type { Props } from "./Board";
import "./study.css";
export default function Opportunities({ user, request }: Props) {
  const ask = academic(user, request);
  const [items, set] = useState<Listing[]>([]);
  const [filter, choose] = useState("mentor");
  const [query, search] = useState("");
  const [error, fail] = useState("");
  const [busy, lock] = useState(false);
  const [revision, update] = useState(0);
  useEffect(() => {
    let active = true;
    ask<Listing[]>("directory")
      .then((rows) => {
        if (active) set(rows);
      })
      .catch((e) => fail(e.message));
    return () => {
      active = false;
    };
  }, [revision]);
  async function act(action: string, data: object, form?: HTMLFormElement) {
    lock(true);
    fail("");
    try {
      await ask(action, { ...data });
      update((n) => n + 1);
      form?.reset();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const visible = items.filter(
    (i) =>
      i.kind === filter &&
      [i.name, i.details, i.title]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <section className="opportunities">
      <small>Campus directory</small>
      <h2>Mentors & teams</h2>
      <div className="actions">
        {["mentor", "project"].map((k) => (
          <button
            key={k}
            className={filter === k ? "" : "plain"}
            onClick={() => {
              choose(k);
              search("");
            }}
          >
            {k === "mentor" ? "Mentors" : "Projects"}
          </button>
        ))}
      </div>
      <details className="study" key={filter}>
        <summary>
          {filter === "mentor" ? "Offer mentorship" : "Recruit teammates"}
        </summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            act(
              "list",
              {
                kind: filter,
                ...Object.fromEntries(new FormData(e.currentTarget)),
              },
              e.currentTarget,
            );
          }}
        >
          <label>
            Listing title
            <input name="title" maxLength={100} required />
          </label>
          <label>
            {filter === "mentor"
              ? "Topics and availability"
              : "Open roles, skills, time commitment and repository"}
            <textarea name="details" maxLength={1500} required />
          </label>
          <button disabled={busy}>Publish listing</button>
        </form>
      </details>
      <input
        type="search"
        placeholder="Search by name, skill or topic"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      {error && <p role="alert">{error}</p>}
      {!visible.length && <p>No matching listings.</p>}
      <div className="listings">
        {visible.map((i) => (
          <article key={i.id}>
            <span className="tag">{i.name}</span>
            <h3>{i.title}</h3>
            <p>{i.details}</p>
            {i.owner === user.id ? (
              <>
                <button
                  disabled={busy}
                  onClick={() =>
                    act("availability", {
                      listing: i.id,
                      enabled: !i.available,
                    })
                  }
                >
                  {i.available ? "Pause requests" : "Resume requests"}
                </button>
                {i.requests.map((a) => (
                  <div key={a.id}>
                    <p>
                      {a.name} · {a.status}
                    </p>
                    {a.status === "pending" && (
                      <div className="actions">
                        {["accepted", "declined"].map((status) => (
                          <button
                            key={status}
                            disabled={busy}
                            onClick={() =>
                              act("decide", {
                                listing: i.id,
                                applicant: a.id,
                                status,
                              })
                            }
                          >
                            {status === "accepted" ? "Accept" : "Decline"}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </>
            ) : i.status ? (
              <span className="badge">Request {i.status}</span>
            ) : (
              <button
                disabled={busy}
                onClick={() => act("apply", { listing: i.id })}
              >
                {filter === "mentor" ? "Request mentorship" : "Request to join"}
              </button>
            )}
          </article>
        ))}
      </div>
      <p>
        Once accepted, use Inbox to request a private conversation. Chat
        requires separate consent.
      </p>
    </section>
  );
}
