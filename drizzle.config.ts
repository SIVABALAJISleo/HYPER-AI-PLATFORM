import fs from "node:fs";
import { defineConfig } from "drizzle-kit";

if (!process.env.DATABASE_URL && fs.existsSync(".env.local")) {
  try {
    process.loadEnvFile?.(".env.local");
  } catch {
    // Ignore if runtime lacks process.loadEnvFile
  }
}

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL || "",
  },
});
