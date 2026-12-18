import type { Props } from "./Board";
import { courses, seed } from "./demo";
export type Ask = <T = unknown>(
  action: string,
  data?: Record<string, unknown>,
) => Promise<T>;
export type Candidate = {
  id: string;
  title: string;
  topic: string;
  solved: boolean;
};
export type Listing = {
  id: string;
  owner: string;
  name: string;
  kind: string;
  title: string;
  details: string;
  available: boolean;
  status?: string;
  requests: { id: string; name: string; status: string }[];
};
export type Pin = {
  id: string;
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  body: string;
  private: boolean;
  name: string;
  parent?: string;
};
export type History = {
  body: string;
  version: number;
  edits: { body: string; version: number }[];
};
type Demo = {
  done: Record<string, string[]>;
  pins: Record<string, Pin[]>;
  history: Record<string, History>;
  list: Listing[];
};
const initial: Demo = {
  done: {},
  pins: {},
  history: {},
  list: [
    {
      id: "mentor",
      owner: "nik",
      name: "Nikhil Roy",
      kind: "mentor",
      title: "Probability and MLE",
      details:
        "Saturday afternoons · Bring a derivation to work through together.",
      available: true,
      requests: [],
    },
    {
      id: "project",
      owner: "maya",
      name: "Maya Sen",
      kind: "project",
      title: "Campus route planner",
      details:
        "Looking for a React developer and a graph algorithms enthusiast. Three hours a week.",
      available: true,
      requests: [],
    },
  ],
};
type Input = {
  course: string;
  topic: string;
  enabled: boolean;
  post: string;
  body: string;
  page: number;
  listing: string;
  kind: string;
  title: string;
  details: string;
  applicant: string;
  status: string;
};
function demo(action: string, p: Input, name: string) {
  const s: Demo =
    JSON.parse(sessionStorage.getItem("hive.study") || "null") ??
    structuredClone(initial);
  const threads: ReturnType<typeof seed> =
    JSON.parse(sessionStorage.getItem("hive.threads") || "null") ?? seed();
  const rows = threads.filter((r) => r.course === p.course);
  const post = threads.find((r) => r.id === p.post);
  const done = (s.done[p.course] ??= []);
  const pins = (s.pins[p.post] ??= []);
  const item = s.list.find((l) => l.id === p.listing)!;
  switch (action) {
    case "study":
      return {
        done,
        versions: [{ topics: courses.find((c) => c.id === p.course)!.topics }],
        counts: Object.fromEntries(
          rows.map((r) => [
            r.topic,
            rows.filter((t) => t.topic === r.topic).length,
          ]),
        ),
      };
    case "progress":
      s.done[p.course] = p.enabled
        ? [...new Set([...done, p.topic])]
        : done.filter((t) => t !== p.topic);
      break;
    case "candidates":
      return rows
        .filter((t) => t.kind === "question")
        .map((t) => ({ ...t, solved: !!t.accepted }));
    case "directory":
      return s.list;
    case "list":
      s.list.unshift({
        id: crypto.randomUUID(),
        owner: "demo",
        name,
        kind: p.kind,
        title: p.title,
        details: p.details,
        available: true,
        requests: [],
      });
      break;
    case "availability":
      item.available = p.enabled;
      break;
    case "apply":
      item.status = "pending";
      break;
    case "preview":
      return {
        body: post?.body,
        answer: post?.answers.find((r) => r.id === post.accepted)?.body,
      };
    case "history":
      return s.history[p.post] ?? { version: 1, body: post?.body, edits: [] };
    case "edit": {
      if (!post) throw Error("Missing post");
      const prev = s.history[p.post] ?? {
        version: 1,
        body: post.body,
        edits: [],
      };
      s.history[p.post] = {
        version: prev.version + 1,
        body: p.body,
        edits: [{ version: prev.version, body: prev.body }, ...prev.edits],
      };
      post.body = p.body;
      sessionStorage.setItem("hive.threads", JSON.stringify(threads));
      break;
    }
    case "badges":
      return [];
    case "pins":
      return pins.filter((a) => a.page === p.page);
    case "annotate":
    case "respond":
      pins.push({ ...p, name, id: crypto.randomUUID() } as unknown as Pin);
      break;
    default:
      throw Error("Requires a campus account.");
  }
  sessionStorage.setItem("hive.study", JSON.stringify(s));
  return { ok: true };
}
export function academic(user: Props["user"], request: Props["request"]): Ask {
  return async <T>(action: string, data: Record<string, unknown> = {}) =>
    (user.id === "demo"
      ? demo(action, data as Input, user.name)
      : await request("academic", "POST", { ...data, action })) as T;
}

// Small, local concept dictionary. No drafts leave the browser for ranking.
function terms(text: string) {
  const normalized = text
    .toLowerCase()
    .replace(/maximum likelihood( estimation)?/g, "mle")
    .replace(/breadth.first( search)?/g, "bfs")
    .replace(/logarithm(s|ic)?/g, "log")
    .replace(/maximi[zs](e|ing|ation)/g, "max")
    .replace(/shortest paths?/g, "shortest");
  return new Set(
    (normalized.match(/[\p{L}\d]+/gu) || []).filter(
      (t) =>
        t.length > 1 &&
        !/^((what|how|why|is|the|of|an|do|we|to|in|take|can|and|for|are|does|it|with|use))$/.test(
          t,
        ),
    ),
  );
}
// A term is represented by the course questions in which it occurs.
// Similarity to neighbouring terms can recover a question with no exact token match.
export function buildIndex(rows: Candidate[]) {
  const contexts = new Map<string, Set<number>>();
  const docs = rows.map((row, i) => {
    const words = terms(row.title),
      topic = terms(row.topic);
    for (const t of new Set([...words, ...topic])) {
      if (!contexts.has(t)) contexts.set(t, new Set());
      contexts.get(t)!.add(i);
    }
    return { row, words, topic };
  });
  return (title: string) => {
    const query = terms(title);
    if (!query.size) return [];
    const weights = new Map<string, number>();
    for (const term of query) {
      const occurrences = contexts.get(term);
      if (!occurrences || occurrences.size < 2) continue;
      const nearby = new Map<string, number>();
      for (const i of occurrences) {
        for (const key of docs[i].words)
          nearby.set(key, (nearby.get(key) ?? 0) + 1);
      }
      for (const [key, common] of nearby) {
        if (common < 2 || query.has(key)) continue;
        const cosine =
          common / Math.sqrt(occurrences.size * contexts.get(key)!.size);
        weights.set(key, Math.max(weights.get(key) ?? 0, cosine * 0.65));
      }
    }
    return docs
      .map(({ row, words, topic }) => {
        let hits = 0;
        for (const term of query)
          hits += words.has(term) ? 1 : topic.has(term) ? 0.65 : 0;
        let related = 0;
        for (const word of words) related += weights.get(word) ?? 0;
        return {
          ...row,
          score:
            (hits + Math.min(0.7, related)) /
            Math.sqrt(Math.max(1, query.size * words.size)),
        };
      })
      .filter((r) => r.score >= 0.22)
      .sort((a, b) => b.score - a.score || Number(b.solved) - Number(a.solved))
      .slice(0, 3);
  };
}
