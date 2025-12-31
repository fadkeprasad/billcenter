import "server-only";
import { Pool } from "pg";

let pool: Pool | null = null;

export function getPool() {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("Missing DATABASE_URL");
    }
    pool = new Pool({
      connectionString,
      max: 10
    });
  }
  return pool;
}
