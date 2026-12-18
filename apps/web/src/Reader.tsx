import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { Ask, Pin } from "./academic";
GlobalWorkerOptions.workerSrc = worker;

type Box = Pick<Pin, "x" | "y" | "w" | "h">;
const style = ({ x, y, w, h }: Box) => ({
  left: x / 100 + "%",
  top: y / 100 + "%",
  width: w / 100 + "%",
  height: h / 100 + "%",
});
function point(e: PointerEvent<HTMLDivElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  const unit = (v: number) => Math.round(10000 * Math.max(0, Math.min(1, v)));
  return {
    x: unit((e.clientX - r.left) / r.width),
    y: unit((e.clientY - r.top) / r.height),
  };
}
export default function Reader({
  post,
  read,
  ask,
}: {
  post: string;
  read: () => Promise<Blob>;
  ask: Ask;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy>();
  const [ready, setReady] = useState(false);
  const [page, turn] = useState(1);
  const [box, select] = useState<Box>();
  const [pins, setPins] = useState<Pin[]>([]);
  const [error, fail] = useState("");
  const [busy, lock] = useState(false);
  const [revision, refresh] = useState(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    let active = true,
      task: ReturnType<typeof getDocument> | undefined;
    async function load() {
      const data = await (await read()).arrayBuffer();
      if (!active) return;
      task = getDocument({ data, maxImageSize: 16000000 });
      const pdf = await task.promise;
      if (active) setDoc(pdf);
    }
    load().catch(() => {
      if (active)
        fail("Could not open this PDF. Try downloading the original.");
    });
    return () => {
      active = false;
      void task?.destroy();
    };
  }, [post]);
  useEffect(() => {
    if (!doc) return;
    let active = true,
      cancel = () => {};
    setReady(false);
    select(undefined);
    start.current = null;
    doc
      .getPage(page)
      .then(async (sheet) => {
        if (!active) return;
        const base = sheet.getViewport({ scale: 1 });
        const viewport = sheet.getViewport({
          scale: Math.min(1550 / base.width, 2250 / base.height),
        });
        const target = canvas.current!;
        target.width = viewport.width;
        target.height = viewport.height;
        const task = sheet.render({ canvas: target, viewport });
        cancel = () => task.cancel();
        await task.promise;
        if (active) setReady(true);
      })
      .catch(() => {
        if (active) fail("Unable to render page.");
      });
    return () => {
      active = false;
      cancel();
    };
  }, [doc, page]);
  useEffect(() => {
    let active = true;
    setPins([]);
    ask<Pin[]>("pins", { post, page })
      .then((rows) => {
        if (active) setPins(rows);
      })
      .catch((e) => fail(e.message));
    return () => {
      active = false;
    };
  }, [page, revision]);
  async function save(form: HTMLFormElement, parent?: string) {
    const data = new FormData(form),
      body = String(data.get("body")).trim();
    if (!body || (!parent && (!box?.h || !box.w))) return;
    lock(true);
    fail("");
    try {
      await ask(parent ? "respond" : "annotate", {
        post,
        page,
        ...box,
        body,
        parent,
        private: data.has("private"),
      });
      form.reset();
      select(undefined);
      refresh((n) => n + 1);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const roots = pins.filter((p) => !p.parent);
  return (
    <div className="reader">
      {error && <p role="alert">{error}</p>}
      {doc && (
        <div className="actions">
          <button disabled={busy || page === 1} onClick={() => turn(page - 1)}>
            Previous page
          </button>
          Page {page} of {doc.numPages}
          <button
            disabled={busy || page === doc.numPages}
            onClick={() => turn(page + 1)}
          >
            Next page
          </button>
        </div>
      )}
      {!ready && !error && <p>Rendering PDF…</p>}
      <div
        className="pdfarea"
        hidden={!ready}
        onPointerDown={(e) => {
          if (!e.isPrimary) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = point(e);
          select(undefined);
        }}
        onPointerMove={(e) => {
          const a = start.current;
          if (!a || !e.isPrimary) return;
          const b = point(e);
          select({
            x: Math.min(a.x, b.x),
            y: Math.min(a.y, b.y),
            w: Math.abs(a.x - b.x),
            h: Math.abs(a.y - b.y),
          });
        }}
        onLostPointerCapture={() => {
          start.current = null;
        }}
      >
        <canvas ref={canvas} aria-label={"PDF page " + page} />
        {roots.map((p, i) => (
          <span key={p.id} style={style(p)}>
            {i + 1}
          </span>
        ))}
        {box && <span className="selection" style={style(box)} />}
      </div>
      {ready && (
        <>
          <p className="hint">
            Drag across the passage or mark the entire page.
          </p>
          <button
            className="plain"
            onClick={() => select({ x: 0, y: 0, w: 10000, h: 10000 })}
          >
            Mark whole page
          </button>
          {!!box?.w && !!box.h && (
            <form
              key={page}
              onSubmit={(e) => {
                e.preventDefault();
                save(e.currentTarget);
              }}
            >
              <label>
                Annotation
                <textarea name="body" required maxLength={2000} />
              </label>
              <label>
                <input type="checkbox" name="private" defaultChecked /> Private
                note · Uncheck to discuss with campus
              </label>
              <button disabled={busy}>Save annotation</button>
            </form>
          )}
          {roots.map((p, i) => (
            <div className="reply" key={p.id}>
              <strong>
                {i + 1} · {p.private ? "Private note" : p.name}
              </strong>
              <p>{p.body}</p>
              {pins
                .filter((r) => r.parent === p.id)
                .map((r) => (
                  <p key={r.id}>
                    <strong>{r.name}</strong> · {r.body}
                  </p>
                ))}
              {!p.private && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    save(e.currentTarget, p.id);
                  }}
                >
                  <input
                    aria-label="Annotation reply"
                    name="body"
                    required
                    maxLength={2000}
                  />
                  <button disabled={busy}>Discuss</button>
                </form>
              )}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
