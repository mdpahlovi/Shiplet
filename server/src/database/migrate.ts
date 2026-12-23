import { migrate } from "drizzle-orm/bun-sql/migrator";
import { db } from "./index";

await migrate(db, {
    migrationsFolder: "./src/database/migration",
});

console.log("Migrations applied successfully!");
process.exit(0);
