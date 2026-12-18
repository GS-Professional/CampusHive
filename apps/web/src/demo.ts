export type Course = {
  id: string;
  code: string;
  title: string;
  topics: string[];
};
export type Reply = { id: string; writer: string; body: string };
export type Post = Reply & {
  course: string;
  topic: string;
  kind: string;
  author: string;
  title: string;
  attachment?: string;
  votes: number;
  voted: boolean;
  saved: boolean;
  accepted?: string;
  responses: number;
  created: string;
};
export type Command = {
  anonymous?: boolean;
  action: string;
  post?: string;
  reply?: string;
  enabled?: boolean;
  course?: string;
  topic?: string;
  filter?: string;
  q?: string;
  offset?: number;
  body?: string;
  title?: string;
  kind?: string;
  attachment?: string;
};
export const courses: Course[] = [
  {
    id: "ml",
    code: "CS501",
    title: "Machine Learning",
    topics: ["Maximum likelihood", "Linear regression", "Clustering"],
  },
  {
    id: "ds",
    code: "CS402",
    title: "Data Structures",
    topics: ["Graphs", "Dynamic programming", "Arrays"],
  },
];
type Thread = Post & { answers: Reply[] };
export function seed(): Thread[] {
  const defaults = {
    kind: "question",
    author: "peer",
    saved: false,
    voted: false,
    responses: 0,
    answers: [],
    created: new Date().toISOString(),
  };
  return [
    {
      ...defaults,
      id: "a",
      author: "demo",
      writer: "Aditi Rao",
      course: "ml",
      topic: "Maximum likelihood",
      title: "Why take the log of the likelihood?",
      body: "Does maximizing $\\log L(\\theta)$ change the estimate?",
      votes: 7,
      responses: 1,
      answers: [
        {
          id: "r",
          writer: "Nikhil Roy",
          body: "For $L>0$, the logarithm is **strictly increasing**. It preserves the ordering of candidate values.",
        },
      ],
    },
    {
      ...defaults,
      id: "b",
      writer: "Maya Sen",
      course: "ds",
      topic: "Graphs",
      kind: "note",
      title: "A quick check for breadth-first search",
      body: "Mark vertices **when enqueuing** to avoid adding the same neighbour twice.",
      votes: 11,
    },
  ];
}
export function localBoard(p: Command, name: string) {
  const posts: Thread[] =
    JSON.parse(sessionStorage.getItem("hive.threads") || "null") ?? seed();
  if (p.action === "courses") return courses;
  if (p.action === "feed") {
    const offset = p.offset || 0;
    return posts
      .filter((t) => {
        const course = courses.find((c) => c.id === t.course)!;
        return (
          (!p.course || p.course === t.course) &&
          (!p.topic || p.topic === t.topic) &&
          (p.filter === "all" ||
            p.filter === t.kind ||
            (p.filter === "saved" && t.saved) ||
            (p.filter === "open" && t.kind === "question" && !t.accepted)) &&
          [
            t.title,
            t.body,
            t.topic,
            course.code,
            course.title,
            ...t.answers.map((a) => a.body),
          ]
            .join(" ")
            .toLowerCase()
            .includes((p.q || "").toLowerCase())
        );
      })
      .slice(offset, offset + 20);
  }
  if (p.action === "publish") {
    posts.unshift({
      id: crypto.randomUUID(),
      writer: p.anonymous ? "Anonymous asker" : name,
      author: "demo",
      created: new Date().toISOString(),
      votes: 0,
      saved: false,
      voted: false,
      answers: [],
      responses: 0,
      body: p.body!,
      course: p.course!,
      topic: p.topic!,
      title: p.title!,
      kind: p.kind!,
      attachment: p.attachment,
    });
  } else {
    const t = posts.find((t) => t.id === p.post)!;
    switch (p.action) {
      case "replies":
        return t.answers;
      case "reply":
        t.answers.push({
          id: crypto.randomUUID(),
          writer:
            t.author === "demo" && t.writer === "Anonymous asker"
              ? "Anonymous asker"
              : name,
          body: p.body!,
        });
        t.responses++;
        break;
      case "accept":
        t.accepted = p.reply;
        break;
      case "save":
        t.saved = !!p.enabled;
        break;
      case "vote":
        t.votes += Number(p.enabled) - Number(t.voted);
        t.voted = !!p.enabled;
        break;
    }
  }
  sessionStorage.setItem("hive.threads", JSON.stringify(posts));
  return { ok: true };
}
