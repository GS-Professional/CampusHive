import * as Y from "yjs";

type EventRow = { seq: number; delta: string };
type Packet = { nonce: string; delta: string };
export type Exchange = (command: {
  action: "push" | "pull";
  room: string;
  after?: number;
  nonce?: string;
  delta?: string;
}) => Promise<unknown>;
function encode(bytes: Uint8Array) {
  let result = "";
  for (let i = 0; i < bytes.length; i += 8192)
    result += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(result);
}
function decode(data: string) {
  return Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
}

// Nonces stay stable across retries. A push never advances the pull cursor.
export function syncRoom(
  doc: Y.Doc,
  room: string,
  exchange: Exchange,
  status: (text: string) => void,
  revoked: () => void,
) {
  let cursor = 0,
    pulling = false,
    again = false,
    pushing = false,
    closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const queue: Packet[] = [];
  let changes: Uint8Array[] = [];
  let buffered = 0;
  function report(error: unknown) {
    if (closed) return;
    if ([401, 403].includes((error as { status?: number })?.status ?? 0)) {
      closed = true;
      revoked();
      return;
    }
    status(
      queue.length || changes.length
        ? "Unsynced edits · Retrying"
        : "Connection interrupted · Retrying",
    );
  }
  async function pull() {
    if (closed) return;
    if (pulling) {
      again = true;
      return;
    }
    pulling = true;
    try {
      do {
        again = false;
        const rows = (await exchange({
          room,
          action: "pull",
          after: cursor,
        })) as EventRow[];
        if (closed) return;
        for (const row of rows) {
          Y.applyUpdate(doc, decode(row.delta), "remote");
          cursor = row.seq;
        }
        if (rows.length === 25) again = true;
      } while (again);
      if (!queue.length && !changes.length) status("Synced");
    } catch (error) {
      report(error);
    } finally {
      pulling = false;
    }
  }
  function pack() {
    if (!changes.length) return;
    const delta = encode(Y.mergeUpdates(changes));
    changes = [];
    buffered = 0;
    queue.push({ delta, nonce: crypto.randomUUID() });
  }
  async function flush() {
    pack();
    if (pushing || closed) return;
    pushing = true;
    try {
      while (queue.length && !closed) {
        await exchange({ room, action: "push", ...queue[0] });
        queue.shift();
      }
      if (!closed && !changes.length) void pull();
    } catch (error) {
      report(error);
    } finally {
      pushing = false;
    }
  }
  function update(delta: Uint8Array, origin: unknown) {
    if (origin === "remote" || closed) return;
    // Keep a burst of pastes and drawing gestures below the RPC payload ceiling.
    if (buffered + delta.length > 60000) pack();
    changes.push(delta);
    buffered += delta.length;
    status("Saving…");
    if (!timer)
      timer = setTimeout(() => {
        timer = undefined;
        void flush();
      }, 550);
  }
  function retry() {
    if (queue.length || changes.length) void flush();
    void pull();
  }
  function warn(e: BeforeUnloadEvent) {
    if (queue.length || changes.length) {
      e.preventDefault();
      e.returnValue = true;
    }
  }
  doc.on("update", update);
  window.addEventListener("beforeunload", warn);
  window.addEventListener("online", retry);
  const poll = setInterval(retry, 8000);
  void pull();
  return {
    pull,
    retry,
    stop() {
      clearInterval(poll);
      clearTimeout(timer);
      doc.off("update", update);
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("online", retry);
      // An unmounted editor cannot replay private writes under a replacement session.
      closed = true;
    },
  };
}

export function localExchange(command: Parameters<Exchange>[0]) {
  const key = "hive.localRoom." + command.room;
  const rows: (EventRow & { nonce: string })[] = JSON.parse(
    sessionStorage.getItem(key) || "[]",
  );
  if (command.action === "pull")
    return rows.slice(command.after ?? 0, (command.after ?? 0) + 25);
  if (!rows.some((r) => r.nonce === command.nonce)) {
    rows.push({
      nonce: command.nonce!,
      seq: rows.length + 1,
      delta: command.delta!,
    });
    sessionStorage.setItem(key, JSON.stringify(rows));
  }
  return { ok: true };
}
