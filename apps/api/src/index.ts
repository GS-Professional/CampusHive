import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";

type Config = {
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  WEB_ORIGIN: string;
};
const app = new Hono<{ Bindings: Config }>();
const profile = z.strictObject({
  name: z.string().trim().min(1).max(60),
  programme: z.string().trim().max(80),
  department: z.string().trim().max(100),
  batch: z.string().regex(/^([0-9]{4})?$/),
  interests: z.string().trim().max(160),
  bio: z.string().trim().max(400),
});
app.use("*", async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  if (
    !c.env?.WEB_ORIGIN ||
    !c.env.SUPABASE_URL ||
    !c.env.SUPABASE_PUBLISHABLE_KEY
  )
    return c.json({ error: "Server configuration missing" }, 503);
  return cors({
    origin: c.env.WEB_ORIGIN,
    allowMethods: ["GET", "POST", "PUT"],
    allowHeaders: ["Authorization", "Content-Type"],
  })(c, next);
});
app.all("/api/*", async (c) => {
  const authorization = c.req.header("Authorization");
  if (!authorization || !/^Bearer [^ ]+$/.test(authorization))
    return c.json({ error: "Sign in required" }, 401);
  const method = c.req.method,
    path = c.req.path;
  let rpc: string,
    args: unknown = {};
  if (
    (path === "/api/rooms" ||
      path === "/api/academic" ||
      path === "/api/board" ||
      path === "/api/community") &&
    method === "POST"
  ) {
    const payload = await c.req.json().catch(() => null);
    if (!payload || typeof payload.action !== "string")
      return c.json({ error: "Invalid board action" }, 400);
    rpc = path.endsWith("rooms")
      ? "collaboration"
      : path.endsWith("academic")
        ? "academic"
        : path.endsWith("community")
          ? "community"
          : "course_board";
    args = { p: payload };
  } else if (path === "/api/join" && method === "POST") rpc = "join_campus";
  else if (path === "/api/me" && method === "PUT") {
    const data = profile.safeParse(await c.req.json().catch(() => null));
    if (!data.success)
      return c.json({ error: "Check the profile fields" }, 400);
    rpc = "save_profile";
    args = { p: data.data };
  } else if (
    method === "GET" &&
    (path === "/api/me" || path.startsWith("/api/profiles/"))
  ) {
    rpc = "campus_profile";
    if (path !== "/api/me") {
      const id = z.uuid().safeParse(path.slice("/api/profiles/".length));
      if (!id.success) return c.json({ error: "Invalid profile ID" }, 400);
      args = { target: id.data };
    }
  } else return c.notFound();
  // Supabase validates the user's bearer token. Never substitute a service role key.
  const response = await fetch(
    new URL("/rest/v1/rpc/" + rpc, c.env.SUPABASE_URL),
    {
      method: "POST",
      headers: {
        authorization,
        apikey: c.env.SUPABASE_PUBLISHABLE_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
    },
  ).catch(() => null);
  if (!response || response.status >= 500)
    return c.json({ error: "Campus service unavailable" }, 503);
  if (response.status === 401) return c.json({ error: "Sign in again" }, 401);
  if (response.status === 429)
    return c.json({ error: "Too many actions. Try again in a minute." }, 429);
  if (rpc === "collaboration" && !response.ok)
    return response.status === 403
      ? c.json({ error: "Room access revoked" }, 403)
      : c.json({ error: "Invalid room update" }, 400);
  if (rpc === "academic" && !response.ok)
    return response.status === 409
      ? c.json({ error: "Content changed. Reopen and retry." }, 409)
      : c.json(
          { error: "Academic action unavailable. Check access and input." },
          403,
        );
  if (rpc === "community" && !response.ok)
    return c.json(
      { error: "Action unavailable. Refresh and check your access." },
      403,
    );
  if (rpc === "course_board" && !response.ok)
    return c.json({ error: "Check your campus access and post details." }, 403);
  if (!response.ok)
    return c.json(
      { error: "Check your verified campus account and membership" },
      403,
    );
  if (rpc === "join_campus") return c.json({ joined: true });
  const result = await response.json();
  return result
    ? c.json(result)
    : c.json({ error: "Profile unavailable" }, 404);
});
export default app;
