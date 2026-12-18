import { useEffect, useRef, useState, type PointerEvent } from "react";
import * as Y from "yjs";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { defaultKeymap, indentWithTab } from "@codemirror/commands";
import {
  defaultHighlightStyle,
  syntaxHighlighting,
  bracketMatching,
} from "@codemirror/language";
import { python } from "@codemirror/lang-python";
import { cpp } from "@codemirror/lang-cpp";
import { javascript } from "@codemirror/lang-javascript";
import { yCollab, yUndoManagerKeymap } from "y-codemirror.next";
import { localExchange, syncRoom } from "./collaboration";
import type { Props } from "./Board";

const modes = { Python: python, "C++": cpp, JavaScript: javascript };
function Editor({ doc }: { doc: Y.Doc }) {
  const ref = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<keyof typeof modes>("Python");
  useEffect(() => {
    const text = doc.getText("source");
    const view = new EditorView({
      parent: ref.current!,
      doc: text.toString(),
      extensions: [
        lineNumbers(),
        modes[mode](),
        bracketMatching(),
        syntaxHighlighting(defaultHighlightStyle),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({
          "aria-label": "Shared code",
          spellcheck: "false",
        }),
        EditorState.transactionFilter.of((tr) =>
          tr.newDoc.length > 12000 &&
          tr.newDoc.length > tr.startState.doc.length &&
          tr.isUserEvent("input")
            ? []
            : tr,
        ),
        keymap.of([...yUndoManagerKeymap, indentWithTab, ...defaultKeymap]),
        yCollab(text, null),
      ],
    });
    return () => view.destroy();
  }, [doc, mode]);
  return (
    <section>
      <div className="actions">
        <h3>Code</h3>
        <select
          aria-label="Syntax highlighting"
          value={mode}
          onChange={(e) => setMode(e.target.value as keyof typeof modes)}
        >
          {Object.keys(modes).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      <div className="source" ref={ref} />
      <p className="hint">
        12,000 characters · Esc then Tab moves focus out of the editor.
      </p>
    </section>
  );
}

const colors = ["#134f4a", "#a83c28", "#324eb3"];
type Stroke = { color: string; points: string };
function Sketch({ doc }: { doc: Y.Doc }) {
  const strokes = doc.getArray<Stroke>("ink");
  const [lines, show] = useState<Stroke[]>(strokes.toArray());
  const [color, paint] = useState(colors[0]);
  const [draft, preview] = useState("");
  const path = useRef<string[]>([]);
  const [undo] = useState(
    () => new Y.UndoManager(strokes, { captureTimeout: 0 }),
  );
  useEffect(() => {
    const sync = () => show(strokes.toArray());
    strokes.observe(sync);
    return () => {
      strokes.unobserve(sync);
      undo.destroy();
    };
  }, [strokes, undo]);
  function extend(e: PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) * 800) / rect.width);
    const y = Math.round(((e.clientY - rect.top) * 500) / rect.height);
    if (path.current.length < 1500) path.current.push(x + "," + y);
    preview(path.current.join(" "));
  }
  return (
    <section>
      <div className="actions">
        <h3>Whiteboard</h3>
        {colors.map((c, i) => (
          <button
            key={c}
            type="button"
            aria-label={["Teal pen", "Red pen", "Blue pen"][i]}
            aria-pressed={c === color}
            className="pen"
            style={{ background: c }}
            onClick={() => paint(c)}
          />
        ))}
        <button className="plain" onClick={() => undo.undo()}>
          Undo
        </button>
        <button className="plain" onClick={() => undo.redo()}>
          Redo
        </button>
      </div>
      <svg
        aria-label="Shared drawing canvas"
        className="sketch"
        viewBox="0 0 800 500"
        fill="none"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
        onPointerDown={(e) => {
          if (!e.isPrimary) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          path.current = [];
          extend(e);
        }}
        onPointerMove={(e) => {
          if (e.isPrimary && path.current.length) extend(e);
        }}
        onPointerUp={(e) => {
          if (!e.isPrimary || !path.current.length) return;
          extend(e);
          strokes.push([{ color, points: path.current.join(" ") }]);
          path.current = [];
          preview("");
        }}
        onPointerCancel={() => {
          path.current = [];
          preview("");
        }}
      >
        {lines.map(
          (s, i) =>
            s &&
            colors.includes(s.color) &&
            typeof s.points === "string" && (
              <polyline key={i} stroke={s.color} points={s.points} />
            ),
        )}
        {draft && <polyline stroke={color} points={draft} />}
      </svg>
      <p className="hint">
        Draw with a finger, mouse or pen. Undo affects your own strokes.
      </p>
    </section>
  );
}

export default function Workspace({
  room,
  user,
  client,
  request,
  dirty,
}: { room: string; dirty: (value: boolean) => void } & Props) {
  const [doc] = useState(() => new Y.Doc());
  const [state, set] = useState("Connecting…");
  const [ready, enable] = useState(false);
  const [denied, deny] = useState(false);
  const handle = useRef<ReturnType<typeof syncRoom> | null>(null);
  useEffect(() => {
    const demo = user.id === "demo";
    const sync = syncRoom(
      doc,
      room,
      async (cmd) =>
        demo ? localExchange(cmd) : request("rooms", "POST", cmd),
      (message) => {
        set(message);
        if (message === "Synced") enable(true);
        dirty(message.startsWith("Saving") || message.startsWith("Unsynced"));
      },
      () => {
        deny(true);
        dirty(false);
      },
    );
    handle.current = sync;
    const channel =
      !demo && client
        ? client
            .channel("workspace-" + room)
            .on(
              "postgres_changes",
              {
                event: "*",
                schema: "public",
                table: "room_signals",
                filter: "room=eq." + room,
              },
              () => void sync.pull(),
            )
            .subscribe((s) => {
              if (s === "SUBSCRIBED") void sync.pull();
            })
        : null;
    return () => {
      sync.stop();
      doc.destroy();
      if (channel && client) void client.removeChannel(channel);
    };
  }, [room, doc, user.id, client]);
  if (denied)
    return <p role="alert">This workspace is no longer accessible.</p>;
  return (
    <>
      <div className="actions">
        <span role="status">{state}</span>
        <button className="plain" onClick={() => handle.current?.retry()}>
          Sync now
        </button>
      </div>
      {ready && (
        <div className="workgrid">
          <Editor doc={doc} />
          <Sketch doc={doc} />
        </div>
      )}
    </>
  );
}
