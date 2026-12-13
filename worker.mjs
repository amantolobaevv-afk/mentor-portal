const noCache = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const json = (value, status = 200) => Response.json(value, { status, headers: noCache });
const fail = (message, status) => json({ message }, status);
const uuid = /^[a-f0-9-]{36}$/;
const MAX_IMAGE = 3 * 1024 * 1024;
const htmlPolicy = "default-src 'self'; img-src 'self' https:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

async function readLimited(request, limit) {
  if (Number(request.headers.get("content-length")) > limit) return null;
  const chunks = [];
  let size = 0;
  const reader = request.body?.getReader();
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) {
          await reader.cancel();
          return null;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

async function rateLimit(db, user, action, limit) {
  const now = Date.now();
  const hour = Math.floor(now / 3600000);
  const row = await db.prepare(`
    INSERT INTO request_limits (owner, action, hour, count) VALUES (?, ?, ?, 1)
    ON CONFLICT(owner, action) DO UPDATE SET hour=excluded.hour,
      count=CASE WHEN request_limits.hour=excluded.hour THEN request_limits.count+1 ELSE 1 END
    WHERE request_limits.hour < excluded.hour OR
      (request_limits.hour=excluded.hour AND request_limits.count < ?)
    RETURNING count
  `).bind(user, action, hour, limit).first();
  if (row) return null;
  return Response.json({ message: "Өтө көп сурам жөнөтүлдү. Кийинчерээк кайра аракет кылыңыз." }, {
    status: 429, headers: { ...noCache, "Retry-After": String(Math.ceil(((hour + 1) * 3600000 - now) / 1000)) },
  });
}

function bookingSlot(date, time, now) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      typeof time !== "string" || !slotPattern.test(time)) return null;
  const instant = new Date(date + "T" + time + ":00+06:00");
  if (!Number.isFinite(+instant) || new Date(+instant + 21600000).toISOString().slice(0, 10) !== date ||
      +instant <= now || +instant > now + 45 * 86400000) return null;
  return instant.toISOString();
}

async function api(request, { DB: db, BUCKET: bucket }, path) {
  const user = request.headers.get("oai-authenticated-user-id");
  const method = request.method;
  if (method === "GET" && path === "/api/catalog") {
    const rows = await db.prepare("SELECT id, data, owner, published FROM profiles WHERE published = 1 OR owner = ? ORDER BY rowid DESC").bind(user).all();
    return json(rows.results.map((row) => ({ ...JSON.parse(row.data), id: row.id, mine: row.owner === user, published: !!row.published })));
  }
  if (!user) return fail("Улантуу үчүн ChatGPT аккаунтуңуз менен кириңиз.", 401);
  if (method === "GET" && uploadPath.test(path)) {
    const object = await bucket.get(path.slice("/api/images/".length));
    if (!object) return fail("Баракча табылган жок.", 404);
    if (object.customMetadata?.owner !== user) {
      const published = await db.prepare(`
        SELECT 1 FROM profiles WHERE published=1 AND owner=? AND
        (json_extract(data, '$.projectPhoto1')=? OR json_extract(data, '$.projectPhoto2')=?)
      `).bind(object.customMetadata?.owner || "", path, path).first();
      if (!published) return fail("Баракча табылган жок.", 404);
    }
    return new Response(object.body, { headers: { ...noCache, "Content-Type": object.httpMetadata.contentType } });
  }
  if (method === "GET" && path === "/api/favorites") {
    const rows = await db.prepare("SELECT mentor FROM favorites WHERE owner=?").bind(user).all();
    return json(rows.results.map(({ mentor }) => mentor));
  }
  if (method === "GET" && path === "/api/stats") {
    const result = await db.prepare(`
      SELECT (SELECT COUNT(*) FROM profile_views WHERE mentor=p.id) AS views,
             (SELECT COUNT(*) FROM (
                SELECT visitor FROM bookings WHERE mentor=p.id
                UNION SELECT visitor FROM cancelled_bookings WHERE mentor=p.id
              )) AS bookings
      FROM profiles p WHERE p.owner=?
    `).bind(user).first();
    return json(result || { views: 0, bookings: 0 });
  }
  if (method === "GET" && path === "/api/notifications") {
    const now = Date.now();
    const [events, reminders] = await db.batch([
      db.prepare(`
        SELECT e.kind, e.slot, e.previous_slot, json_extract(p.data, '$.name') AS mentor
        FROM booking_events e JOIN profiles p ON p.id=e.mentor
        WHERE e.visitor=? OR p.owner=? ORDER BY e.id DESC LIMIT 50
      `).bind(user, user),
      db.prepare(`
        SELECT 'reminder' AS kind, b.slot, json_extract(p.data, '$.name') AS mentor
        FROM bookings b JOIN profiles p ON p.id=b.mentor
        WHERE (b.visitor=? OR p.owner=?) AND b.slot>? AND b.slot<=? ORDER BY b.slot
      `).bind(user, user, new Date(now).toISOString(), new Date(now + 86400000).toISOString()),
    ]);
    return json([...reminders.results, ...events.results]);
  }
  if (method === "GET" && path === "/api/bookings") {
    const rows = await db.prepare(`
      WITH history AS (
        SELECT id, mentor, visitor, name, email, slot, NULL AS cancelled_at FROM bookings
        UNION ALL
        SELECT id, mentor, visitor, name, email, slot, cancelled_at FROM cancelled_bookings
      )
      SELECT b.id, b.mentor AS mentor_id, b.slot, b.name, b.email, b.visitor = ? AS own, p.data,
             r.booking IS NOT NULL AS reviewed, b.cancelled_at
      FROM history b JOIN profiles p ON p.id = b.mentor
      LEFT JOIN reviews r ON r.booking = b.id
      WHERE b.visitor = ? OR p.owner = ? ORDER BY b.slot
    `).bind(user, user, user).all();
    return json(rows.results.map(({ data, ...row }) => ({ ...row, mentor: JSON.parse(data).name })));
  }
  const mentorPath = path.match(/^\/api\/mentors\/([a-f0-9-]{36})$/);
  if (method === "GET" && mentorPath) {
    const profile = await db.prepare("SELECT owner, published FROM profiles WHERE id = ?").bind(mentorPath[1]).first();
    if (!profile || (!profile.published && profile.owner !== user)) return fail("Баракча табылган жок.", 404);
    const rows = await db.prepare(`
      SELECT b.slot, r.body, b.name FROM bookings b LEFT JOIN reviews r ON r.booking = b.id
      WHERE b.mentor = ? ORDER BY b.slot DESC
    `).bind(mentorPath[1]).all();
    return json({
      taken: rows.results.filter((row) => row.slot > new Date().toISOString()).map((row) => row.slot),
      reviews: rows.results.filter((row) => row.body).map(({ name, body }) => ({ name, body })),
    });
  }
  if (method !== "POST") return fail("Баракча табылган жок.", 404);
  if (request.headers.get("origin") !== new URL(request.url).origin) return fail("Сурам кабыл алынган жок.", 403);
  if (path === "/api/images") {
    const type = request.headers.get("content-type");
    if (!["image/jpeg", "image/png", "image/webp"].includes(type)) return fail("JPG, PNG же WebP сүрөтүн тандаңыз.", 415);
    const limited = await rateLimit(db, user, "image", 12);
    if (limited) return limited;
    const bytes = await readLimited(request, MAX_IMAGE);
    if (!bytes) return fail("Сүрөт 3 МБдан ашпашы керек.", 413);
    const png = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte);
    const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const webp = new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" &&
      new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP";
    if (!(type === "image/png" ? png : type === "image/jpeg" ? jpeg : webp)) return fail("JPG, PNG же WebP сүрөтүн тандаңыз.", 415);
    const id = crypto.randomUUID();
    await bucket.put(id, bytes, { httpMetadata: { contentType: type }, customMetadata: { owner: user } });
    return json({ path: "/api/images/" + id }, 201);
  }
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return fail("Маалымат форматы туура эмес.", 415);
  const raw = await readLimited(request, 12000);
  if (!raw) return fail("Маалымат өтө чоң.", 413);
  let body;
  try { body = JSON.parse(new TextDecoder().decode(raw)); } catch { return fail("Маалымат туура эмес.", 400); }
  if (!body || typeof body !== "object") return fail("Маалымат туура эмес.", 400);

  if (path === "/api/favorites") {
    const { mentor, saved } = body;
    if (typeof mentor !== "string" || typeof saved !== "boolean") return fail("Маалымат туура эмес.", 400);
    if (!saved) await db.prepare("DELETE FROM favorites WHERE owner=? AND mentor=?").bind(user, mentor).run();
    else {
      const sample = ["aida", "bek", "alina"].includes(mentor);
      if (!sample && (!uuid.test(mentor) || !await db.prepare("SELECT id FROM profiles WHERE id=? AND published=1").bind(mentor).first())) {
        return fail("Баракча табылган жок.", 404);
      }
      await db.prepare("INSERT OR IGNORE INTO favorites(owner,mentor) VALUES (?,?)").bind(user, mentor).run();
    }
    return json({ saved });
  }
  if (path === "/api/views") {
    if (typeof body.mentor !== "string" || !uuid.test(body.mentor)) return fail("Маалымат туура эмес.", 400);
    await db.prepare(`
      INSERT OR IGNORE INTO profile_views(mentor,visitor,day)
      SELECT id,?,? FROM profiles WHERE id=? AND published=1 AND owner<>?
    `).bind(user, new Date(Date.now() + 21600000).toISOString().slice(0, 10), body.mentor, user).run();
    return json({ ok: true });
  }
  if (path === "/api/profile") {
    const profile = validate(body);
    if (!profile) return fail("Резюменин талааларын текшериңиз.", 400);
    for (const image of [profile.projectPhoto1, profile.projectPhoto2]) {
      if (!uploadPath.test(image)) continue;
      const object = await bucket.head(image.slice("/api/images/".length));
      if (object?.customMetadata?.owner !== user) return fail("Сүрөт жеткиликтүү эмес.", 400);
    }
    const row = await db.prepare(`
      INSERT INTO profiles (id, owner, data) VALUES (?, ?, ?)
      ON CONFLICT(owner) DO UPDATE SET data=excluded.data, published=1 RETURNING id
    `).bind(crypto.randomUUID(), user, JSON.stringify(profile)).first();
    return json({ ...profile, id: row.id, mine: true, published: true });
  }
  if (path === "/api/profile/visibility") {
    if (typeof body.published !== "boolean") return fail("Маалымат туура эмес.", 400);
    const row = await db.prepare("UPDATE profiles SET published = ? WHERE owner = ? RETURNING id")
      .bind(body.published ? 1 : 0, user).first();
    return row ? json({ id: row.id, published: body.published }) : fail("Баракча табылган жок.", 404);
  }
  if (path === "/api/bookings/cancel") {
    if (typeof body.id !== "string" || !/^[a-f0-9-]{36}$/.test(body.id)) return fail("Маалымат туура эмес.", 400);
    const now = new Date().toISOString();
    await db.batch([
      db.prepare(`
        INSERT INTO cancelled_bookings (id, mentor, visitor, name, email, slot, cancelled_at)
        SELECT b.id, b.mentor, b.visitor, b.name, b.email, b.slot, ?
        FROM bookings b JOIN profiles p ON p.id = b.mentor
        WHERE b.id = ? AND b.slot > ? AND (b.visitor = ? OR p.owner = ?)
        ON CONFLICT(id) DO NOTHING
      `).bind(now, body.id, now, user, user),
      db.prepare(`
        DELETE FROM bookings WHERE id = ? AND EXISTS (
          SELECT 1 FROM cancelled_bookings c JOIN profiles p ON p.id = c.mentor
          WHERE c.id = bookings.id AND (c.visitor = ? OR p.owner = ?)
        )
      `).bind(body.id, user, user),
    ]);
    const record = await db.prepare(`
      SELECT c.id FROM cancelled_bookings c JOIN profiles p ON p.id = c.mentor
      WHERE c.id = ? AND (c.visitor = ? OR p.owner = ?)
    `).bind(body.id, user, user).first();
    return record ? json({ ok: true }) : fail("Бул жолугушууну жокко чыгара албайсыз.", 409);
  }
  if (path === "/api/bookings") {
    const limited = await rateLimit(db, user, "booking", 15);
    if (limited) return limited;
    const { mentor, date, time } = body;
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim() : "";
    if (typeof mentor !== "string" || !/^[a-f0-9-]{36}$/.test(mentor) || !name || name.length > 80 ||
        email.length > 160 || !emailPattern.test(email) || typeof date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) || typeof time !== "string" || !slotPattern.test(time)) {
      return fail("Күндү, убакытты жана байланыш маалыматын текшериңиз.", 400);
    }
    const slot = bookingSlot(date, time, Date.now());
    if (!slot) return fail("Жеткиликтүү күндү тандаңыз.", 400);
    const row = await db.prepare("SELECT owner, data, published FROM profiles WHERE id = ?").bind(mentor).first();
    if (!row || !row.published || row.owner === user || !timesForDate(JSON.parse(row.data), date).includes(time)) {
      return fail("Бул убакыт жеткиликтүү эмес.", 409);
    }
    const id = crypto.randomUUID();
    const result = await db.prepare(`
      INSERT INTO bookings (id, mentor, visitor, name, email, slot)
      SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM profiles WHERE id = ? AND data = ? AND published = 1)
      AND NOT EXISTS (SELECT 1 FROM bookings WHERE visitor = ? AND slot = ?)
      ON CONFLICT DO NOTHING
    `).bind(id, mentor, user, name, email, slot, mentor, row.data, user, slot).run();
    if (!result.meta.changes) {
      const existing = await db.prepare("SELECT id, slot FROM bookings WHERE mentor = ? AND visitor = ? AND slot = ?")
        .bind(mentor, user, slot).first();
      return existing ? json(existing) : fail("Убакыт бош эмес. Башка убакыт тандаңыз.", 409);
    }
    return json({ id, slot }, 201);
  }
  if (path === "/api/bookings/move") {
    const limited = await rateLimit(db, user, "booking", 15);
    if (limited) return limited;
    if (typeof body.id !== "string" || !uuid.test(body.id)) return fail("Маалымат туура эмес.", 400);
    const now = Date.now();
    const slot = bookingSlot(body.date, body.time, now);
    if (!slot) return fail("Жеткиликтүү күндү тандаңыз.", 400);
    const booking = await db.prepare(`
      SELECT b.mentor,b.slot,p.data FROM bookings b JOIN profiles p ON p.id=b.mentor
      WHERE b.id=? AND b.visitor=? AND b.slot>? AND p.published=1
    `).bind(body.id, user, new Date(now).toISOString()).first();
    if (!booking || !timesForDate(JSON.parse(booking.data), body.date).includes(body.time)) {
      return fail("Бул убакыт жеткиликтүү эмес.", 409);
    }
    const result = await db.prepare(`
      UPDATE OR IGNORE bookings SET slot=? WHERE id=? AND visitor=? AND slot=?
        AND EXISTS(SELECT 1 FROM profiles WHERE id=? AND data=? AND published=1)
        AND NOT EXISTS(SELECT 1 FROM bookings WHERE visitor=? AND slot=? AND id<>?)
    `).bind(slot, body.id, user, booking.slot, booking.mentor, booking.data, user, slot, body.id).run();
    return result.meta.changes ? json({ id: body.id, slot }) : fail("Убакыт бош эмес. Башка убакыт тандаңыз.", 409);
  }
  if (path === "/api/reviews") {
    const review = typeof body.body === "string" ? body.body.trim() : "";
    if (typeof body.booking !== "string" || !uuid.test(body.booking) || !review || review.length > 600) {
      return fail("Пикириңизди жазыңыз.", 400);
    }
    const result = await db.prepare(`
      INSERT INTO reviews (booking, body) SELECT id, ? FROM bookings
      WHERE id = ? AND visitor = ? AND slot <= ? ON CONFLICT(booking) DO NOTHING
    `).bind(review, body.booking, user, new Date().toISOString()).run();
    return result.meta.changes ? json({ ok: true }, 201) : fail("Бул жолугушууга пикир калтыра албайсыз.", 409);
  }
  return fail("Баракча табылган жок.", 404);
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    const bookingMentor = path.match(/^\/enter\/booking\/([a-f0-9-]{36})$/)?.[1];
    if (bookingMentor && request.method === "GET") {
      return new Response(null, { status: 302, headers: { ...noCache, Location: "/#mentor=" + bookingMentor } });
    }
    if (request.method === "POST" && (path === "/api/bookings" || path === "/api/bookings/move")) {
      return fail("Баракча табылган жок.", 404);
    }
    if (path === "/enter/mentor" || path === "/enter/seeker") {
      if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
      const destination = path === "/enter/mentor" ? "/#mentor-home" : "/#catalog";
      const location = request.headers.get("oai-authenticated-user-id")
        ? destination
        : "/signin-with-chatgpt?return_to=" + encodeURIComponent(path);
      return new Response(null, { status: 302, headers: { ...noCache, Location: location } });
    }
    if (path.startsWith("/api/")) {
      if (env.MENTOR_PORTAL_SUPABASE_URL && env.MENTOR_PORTAL_PROXY_SECRET) {
        const headers = new Headers();
        for (const field of ["content-type", "origin", "oai-authenticated-user-id"]) {
          const value = request.headers.get(field);
          if (value) headers.set(field, value);
        }
        headers.set("x-mentor-portal-secret", env.MENTOR_PORTAL_PROXY_SECRET);
        try {
          const endpoint = env.MENTOR_PORTAL_SUPABASE_URL.trim().replace(/\/+$/, "");
          return await fetch(endpoint + path, {
            method: request.method, headers, body: request.body, redirect: "manual",
          });
        } catch (error) {
          console.error("MentorPortal Supabase connection failed", error.name, error.message);
          return fail("Маалыматты жүктөө мүмкүн болгон жок. Кайра аракет кылыңыз.", 502);
        }
      }
      try { return await api(request, env, path); }
      catch (error) {
        console.error("MentorPortal API failed", error);
        return fail("Маалыматты жүктөө мүмкүн болгон жок. Кайра аракет кылыңыз.", 500);
      }
    }
    const asset = assets[path === "/" ? "/index.html" : path];
    if (!asset) return new Response("Баракча табылган жок.", { status: 404 });
    return new Response(Uint8Array.from(atob(asset[1]), (char) => char.charCodeAt(0)), {
      headers: {
        "Content-Type": asset[0], ...noCache,
        ...(asset[0].startsWith("text/html") ? {
          "Content-Security-Policy": htmlPolicy,
          "X-Frame-Options": "DENY",
          "Referrer-Policy": "strict-origin-when-cross-origin",
        } : {}),
      },
    });
  },
};
