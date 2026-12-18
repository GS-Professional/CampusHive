import { it, expect } from "vitest";
import { buildIndex } from "../apps/web/src/academic";
const rank = buildIndex(
  [
    "MLE derivation",
    "Queue traversal",
    "Queue traversal order",
    "Traversal cost",
    "Matrix rank",
  ].map((title, id) => ({
    title,
    id: String(id),
    solved: false,
    topic: "Algorithms",
  })),
);
it("recognises academic abbreviations", () =>
  expect(rank("maximum likelihood estimation")[0].title).toBe(
    "MLE derivation",
  ));
it("finds related terms via repeated co-occurrence", () => {
  expect(rank("queue").map((x) => x.title)).toContain("Traversal cost");
  expect(rank("unrelated")).toEqual([]);
});
