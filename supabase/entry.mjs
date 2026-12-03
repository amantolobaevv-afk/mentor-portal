import postgres from "npm:postgres@3.4.7";
import { createClient } from "npm:@supabase/supabase-js@2.86.0";

const siteOrigin = "https://mentor-portal-kg.mr-esenbekov.chatgpt.site";
const dbUrl = Deno.env.get("SUPABASE_DB_URL");
const supabaseUrl = Deno.env.get("SUPABASE_URL");
const secrets = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
const storageKey = secrets.default || Object.values(secrets)[0] || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const serviceSecret = Deno.env.get("MENTOR_PORTAL_PROXY_SECRET");
const sql = postgres(dbUrl, { prepare: false, max: 2, idle_timeout: 10 });
const bucket = createClient(supabaseUrl, storageKey, { auth: { persistSession: false } })
  .storage.from("mentor-portal-images");
const backend = { DB: databaseForWorker(sql), BUCKET: storageForWorker(sql, bucket) };

Deno.serve(async (incoming) => {
  const presented = incoming.headers.get("x-mentor-portal-secret") || "";
  const a = new TextEncoder().encode(presented);
  const b = new TextEncoder().encode(serviceSecret || "");
  let difference = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) difference |= (a[i] || 0) ^ b[i];
  if (!serviceSecret || difference !== 0) {
    return new Response("Unauthorized", { status: 401 });
  }
  const path = new URL(incoming.url).pathname.replace(/^.*?\/mentor-portal(?=\/|$)/, "");
  if (!path.startsWith("/api/")) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  for (const field of ["content-type", "content-length", "origin", "oai-authenticated-user-id"]) {
    const value = incoming.headers.get(field);
    if (value) headers.set(field, value);
  }
  const request = new Request(siteOrigin + path, { method: incoming.method, headers, body: incoming.body });
  try { return await api(request, backend, path); }
  catch (error) {
    console.error("MentorPortal backend error", error.code || error.name);
    return fail("Маалыматты жүктөө мүмкүн болгон жок. Кайра аракет кылыңыз.", 500);
  }
});
