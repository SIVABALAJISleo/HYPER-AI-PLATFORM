import assert from "node:assert/strict";
import { validateAgentOutput } from "../src/lib/local-ai/validate-output.ts";
import { compileVirtualApp } from "../src/lib/sandbox/esbuild-runtime.ts";
import { applySearchReplacePatch } from "../src/lib/local-ai/patch-applier.ts";
import { applyProjectMigration, runProjectSql } from "../src/lib/sandbox/pglite-runtime.ts";
import { createYjsProjectRoom } from "../src/lib/collab/yjs-provider.ts";
import { generateHyperCiWorkflow } from "../src/lib/github/actions-scaffold.ts";

const LIVE_URL = process.env.LIVE_URL || "https://hyper-ai-platform.vercel.app";

async function main() {
  // 1-2. Plan -> Code + Validation
  const files = {
    "package.json": JSON.stringify({ dependencies: {} }),
    "src/main.tsx": `export const appName = "Todo App"; document.getElementById("root")!.innerHTML = "<h1>" + appName + "</h1>";`,
  };
  const validated = validateAgentOutput(files);
  assert.equal(validated.valid, true);

  // 3. Code -> Live Preview (esbuild-wasm)
  const compiled = await compileVirtualApp(validated.sanitizedFiles);
  assert.equal(compiled.ok, true);
  assert.ok(compiled.html.includes("hyper-preview"));

  // 4. Preview -> Iterate (surgical diff)
  const patched = applySearchReplacePatch(validated.sanitizedFiles["src/main.tsx"], [
    { search: '"Todo App"', replace: '"Todo App v2"' },
  ]);
  assert.equal(patched.ok, true);

  // 5-6. PGlite schema + query
  await applyProjectMigration(
    "full-e2e-todo",
    "001_todos",
    "CREATE TABLE IF NOT EXISTS todos (id SERIAL PRIMARY KEY, title TEXT NOT NULL);"
  );
  await runProjectSql("full-e2e-todo", "INSERT INTO todos (title) VALUES ($1)", ["Ship"]);
  const rows = await runProjectSql("full-e2e-todo", "SELECT title FROM todos");
  assert.equal(rows.rows[0].title, "Ship");

  // 7. Export/CI + 9. Collaboration (Yjs)
  assert.ok(generateHyperCiWorkflow().includes("npx tsc --noEmit"));
  const room = createYjsProjectRoom(validated.sanitizedFiles);
  assert.ok(room.getText("src/main.tsx").toString().includes("Todo App"));
  room.destroy();

  // Live URL public route checks
  for (const route of ["/contact", "/terms", "/privacy", "/refund", "/pricing", "/status"]) {
    const res = await fetch(`${LIVE_URL}${route}`, { redirect: "manual" });
    assert.equal(res.status, 200, `Expected 200 on ${LIVE_URL}${route}, got ${res.status}`);
  }

  console.log(`FULL WORKFLOW E2E PASSED against ${LIVE_URL}`);
}

main().catch((err) => {
  console.error("FULL WORKFLOW E2E FAILED:", err);
  process.exit(1);
});
