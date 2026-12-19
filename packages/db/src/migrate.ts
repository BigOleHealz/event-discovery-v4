import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb } from "./client";

const db = createDb();
await migrate(db, { migrationsFolder: new URL("../migrations", import.meta.url).pathname });
console.log("Migrations applied.");
await db.$client.end();
