import { migrate } from "drizzle-orm/bun-sql/migrator";
import path from "node:path";
import { db } from "./index";

await migrate(db, {
    migrationsFolder: path.resolve(import.meta.dir, "migration"),
});

console.log("Migrations applied successfully!");
process.exit(0);
