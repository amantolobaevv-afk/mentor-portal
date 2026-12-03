// Only SQL written in worker.mjs reaches this adapter. Request values are bound separately.
export function postgresQuery(sql) {
  let parameter = 0;
  const ignoreInsert = /INSERT OR IGNORE/i.test(sql);
  const ignoreUpdate = /UPDATE OR IGNORE/i.test(sql);
  let query = sql
    .replace(/json_extract\(([\w.]+), '\$\.(\w+)'\)/g, "($1->>'$2')")
    .replace(/\bpublished\s*=\s*1\b/g, "published=TRUE")
    .replace(/\bpublished\s*=\s*\?/g, "published=?::integer::boolean")
    .replace(/\bORDER BY rowid DESC\b/g, "ORDER BY id")
    .replace(/\bNULL AS cancelled_at\b/g, "NULL::timestamptz AS cancelled_at")
    .replace(/\bINSERT OR IGNORE\b/gi, "INSERT")
    .replace(/\bUPDATE OR IGNORE\b/gi, "UPDATE")
    .replace(/\?/g, () => "$" + ++parameter);
  // INSERT ... SELECT without a FROM needs explicit types for PostgreSQL parameters.
  query = query.replace(/SELECT \$1, \$2, \$3, \$4, \$5, \$6 WHERE EXISTS/, 
    "SELECT $1::uuid, $2::uuid, $3::text, $4::text, $5::text, $6::timestamptz WHERE EXISTS");
  query = query.replace(/SELECT id,\$1,\$2 FROM profiles/, "SELECT id,$1::text,$2::date FROM profiles");
  if (/INSERT INTO cancelled_bookings/.test(query)) {
    query = query.replace("ON CONFLICT(id)", "FOR UPDATE OF b ON CONFLICT(id)");
  }
  if (ignoreInsert) query += " ON CONFLICT DO NOTHING";
  return { query, ignoreUpdate };
}

function rowsForWorker(rows) {
  return rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [
    key, value instanceof Date ? value.toISOString() :
      key === "data" && value && typeof value === "object" ? JSON.stringify(value) : value,
  ])));
}

export function databaseForWorker(sql) {
  const lockSchema = (tx) => tx.unsafe("SET LOCAL search_path = mentor_portal, pg_catalog");
  async function execute(client, statement) {
    const rows = await client.unsafe(statement.query, statement.values);
    return { results: rowsForWorker(rows), meta: { changes: rows.count } };
  }
  async function transaction(action) {
    return sql.begin(async (tx) => {
      await lockSchema(tx);
      return action(tx);
    });
  }
  return {
    prepare(source) {
      return {
        bind(...values) {
          const statement = { ...postgresQuery(source), values };
          const run = async () => {
            try { return await transaction((tx) => execute(tx, statement)); }
            catch (error) {
              if (statement.ignoreUpdate && error.code === "23505") return { results: [], meta: { changes: 0 } };
              throw error;
            }
          };
          return { statement, all: run, run, first: async () => (await run()).results[0] };
        },
      };
    },
    batch(statements) {
      return transaction(async (tx) => {
        const results = [];
        for (const { statement } of statements) results.push(await execute(tx, statement));
        return results;
      });
    },
  };
}

export function storageForWorker(sql, bucket) {
  async function ownerOf(id) {
    const path = "/api/images/" + id;
    const [row] = await sql`
      SELECT owner FROM mentor_portal.image_owners WHERE id = ${id}
      UNION ALL
      SELECT owner FROM mentor_portal.profiles
      WHERE data->>'projectPhoto1' = ${path} OR data->>'projectPhoto2' = ${path}
      LIMIT 1
    `;
    return row?.owner;
  }
  return {
    async head(id) {
      const owner = await ownerOf(id);
      return owner ? { customMetadata: { owner } } : null;
    },
    async get(id) {
      const owner = await ownerOf(id);
      if (!owner) return null;
      const { data, error } = await bucket.download(id);
      if (error) {
        if (String(error.statusCode) === "404") return null;
        throw error;
      }
      return { body: data.stream(), httpMetadata: { contentType: data.type }, customMetadata: { owner } };
    },
    async put(id, bytes, metadata) {
      const { error } = await bucket.upload(id, bytes, { contentType: metadata.httpMetadata.contentType, upsert: false });
      if (error) throw error;
      try {
        await sql`INSERT INTO mentor_portal.image_owners(id, owner) VALUES (${id}, ${metadata.customMetadata.owner})`;
      } catch (error) {
        await bucket.remove([id]);
        throw error;
      }
    },
  };
}
