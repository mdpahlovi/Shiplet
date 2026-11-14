import { mock } from "bun:test";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import path from "node:path";

if (!process.env.DATABASE_URL?.includes("_test")) {
    throw new Error(`Refusing to run tests against a non-test database: ${process.env.DATABASE_URL}`);
}

// Never send real emails from tests
mock.module("../src/lib/email", () => ({
    email: {
        verifyEmail: async () => {},
        resetPassword: async () => {},
    },
}));

const { db } = await import("../src/database");

await migrate(db, { migrationsFolder: path.resolve(import.meta.dir, "../src/database/migration") });
await db.execute(sql`TRUNCATE TABLE "user", "organization" CASCADE`);
