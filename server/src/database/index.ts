import { SQL } from "bun";
import { drizzle } from "drizzle-orm/bun-sql";
import * as schema from "./schema";

const pg = new SQL({
    url: process.env.DATABASE_URL,
});
export const db = drizzle(pg, { schema });
