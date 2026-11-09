import { migrate } from "drizzle-orm/bun-sql/migrator";
import { db } from "./index";
import path from "node:path";

await migrate(db, {
    migrationsFolder: path.resolve(import.meta.dir, "migration"),
});

console.log("Migrations applied successfully!");
process.exit(0);
