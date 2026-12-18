import { it, expect, vi, afterEach } from "vitest";
import app from "../apps/api/src";
const env = {
  WEB_ORIGIN: "https://web.test",
  SUPABASE_URL: "https://db.test",
  SUPABASE_PUBLISHABLE_KEY: "public",
};
const headers = { Authorization: "Bearer test" };
afterEach(() => {
  vi.unstubAllGlobals();
});
it("requires authentication", async () =>
  expect((await app.request("/api/me", {}, env)).status).toBe(401));
it("rejects role injection", async () => {
  const data = {
    name: "Test",
    bio: "",
    interests: "",
    batch: "",
    programme: "",
    department: "",
    role: "ta",
  };
  expect(
    (
      await app.request(
        "/api/me",
        { method: "PUT", headers, body: JSON.stringify(data) },
        env,
      )
    ).status,
  ).toBe(400);
});
it("passes caller credentials to PostgREST without leaking upstream errors", async () => {
  const mock = vi.fn(
    async () => new Response("private error", { status: 403 }),
  );
  vi.stubGlobal("fetch", mock);
  const res = await app.request("/api/join", { method: "POST", headers }, env);
  expect(res.status).toBe(403);
  expect(await res.text()).not.toContain("private error");
  expect(mock).toHaveBeenCalledWith(
    new URL("https://db.test/rest/v1/rpc/join_campus"),
    expect.objectContaining({
      headers: expect.objectContaining({ authorization: "Bearer test" }),
    }),
  );
});
it("forwards campus feed filters through the authenticated RPC", async () => {
  const payload = { action: "feed", q: "regression", filter: "saved" };
  const upstream = vi.fn(async () => Response.json([]));
  vi.stubGlobal("fetch", upstream);
  const response = await app.request(
    "/api/board",
    { method: "POST", headers, body: JSON.stringify(payload) },
    env,
  );
  expect(await response.json()).toEqual([]);
  expect(upstream).toHaveBeenCalledWith(
    new URL("https://db.test/rest/v1/rpc/course_board"),
    expect.objectContaining({ body: JSON.stringify({ p: payload }) }),
  );
});
it("routes messages through the community RPC and preserves rate limits", async () => {
  const upstream = vi.fn(
    async () => new Response("internal text", { status: 429 }),
  );
  vi.stubGlobal("fetch", upstream);
  const response = await app.request(
    "/api/community",
    {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "send", body: "hello" }),
    },
    env,
  );
  expect(response.status).toBe(429);
  expect(await response.text()).not.toContain("internal text");
  expect(upstream).toHaveBeenCalledWith(
    new URL("https://db.test/rest/v1/rpc/community"),
    expect.objectContaining({ method: "POST" }),
  );
});
it("reports optimistic edit conflicts without exposing SQL", async () => {
  const mock = vi.fn(async () => new Response("db internals", { status: 409 }));
  vi.stubGlobal("fetch", mock);
  const result = await app.request(
    "/api/academic",
    {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "edit", version: 1 }),
    },
    env,
  );
  expect(result.status).toBe(409);
  expect(await result.text()).not.toContain("db internals");
  expect(mock).toHaveBeenCalledWith(
    new URL("https://db.test/rest/v1/rpc/academic"),
    expect.objectContaining({ method: "POST" }),
  );
});
it("preserves room access denial without returning upstream details", async () => {
  const mock = vi.fn(
    async () => new Response("private db error", { status: 403 }),
  );
  vi.stubGlobal("fetch", mock);
  const response = await app.request(
    "/api/rooms",
    {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "pull", room: "test" }),
    },
    env,
  );
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({ error: "Room access revoked" });
  expect(mock).toHaveBeenCalledWith(
    new URL("https://db.test/rest/v1/rpc/collaboration"),
    expect.objectContaining({ method: "POST" }),
  );
});
