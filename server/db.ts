import { neonConfig, Pool } from "@neondatabase/serverless";
import { drizzle as drizzleNeonServerless } from "drizzle-orm/neon-serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-http";
import { neon } from "@neondatabase/serverless";
import ws from "ws";

const databaseUrl = process.env.DATABASE_URL!;
const isLocalPostgres =
  process.env.DIG_IN_CONTAINER === "1" ||
  /@(localhost|127\.0\.0\.1|postgres)(:\d+)?\//i.test(databaseUrl);

// drizzle-orm/neon-http type used as common interface
type DbType = ReturnType<typeof drizzleNeon>;

let db: DbType;

if (isLocalPostgres) {
  const [{ drizzle: drizzlePostgres }, { default: postgres }] = await Promise.all([
    import("drizzle-orm/postgres-js"),
    import("postgres"),
  ]);
  db = drizzlePostgres(
    postgres(databaseUrl, {
      max: 10,
      connection: { search_path: "public" },
    }),
  ) as unknown as DbType;
} else {
  // Use the WebSocket-based Pool driver — far more reliable than the HTTP driver
  // (HTTP driver can return null on concurrent queries / after compute wake-up)
  neonConfig.webSocketConstructor = ws;
  const pool = new Pool({ connectionString: databaseUrl });
  db = drizzleNeonServerless({ client: pool }) as unknown as DbType;
}

export { db };
