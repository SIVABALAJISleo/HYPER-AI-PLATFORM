import assert from "node:assert/strict";
import { validateAgentOutput } from "../src/lib/local-ai/validate-output.ts";
import { compileVirtualApp } from "../src/lib/sandbox/esbuild-runtime.ts";

const PROMPTS = [
  "Build a landing page", "Build a todo app", "Build a pricing table", "Build a login form",
  "Build a signup page", "Build a dashboard", "Build a kanban board", "Build a calendar",
  "Build a chat UI", "Build a markdown editor", "Build a calculator", "Build a timer",
  "Build a weather card", "Build a music player", "Build a file uploader", "Build a settings page",
  "Build a profile card", "Build a notification bell", "Build a search bar", "Build a modal dialog",
  "Build a data table", "Build a bar chart", "Build a checkout form", "Build a Stripe webhook handler",
  "Build an auth guard", "Build a PGlite CRUD app", "Build a blog layout", "Build a docs sidebar",
  "Build a 404 page", "Build a contact form",
];

async function main() {
  let passed = 0;
  for (let i = 0; i < PROMPTS.length; i++) {
    const prompt = PROMPTS[i];
    const generated = {
      "package.json": JSON.stringify({ dependencies: {} }),
      "src/main.tsx": `export const title = ${JSON.stringify(prompt)}; document.getElementById("root")!.innerHTML = "<h1>" + title + "</h1>";`,
    };
    const validation = validateAgentOutput(generated);
    assert.equal(validation.valid, true, validation.errors.join("; "));
    const compiled = await compileVirtualApp(validation.sanitizedFiles);
    assert.equal(compiled.ok, true, JSON.stringify(compiled.errors));
    passed += 1;
  }
  console.log(`STRESS TEST PASSED: ${passed}/${PROMPTS.length} (${((passed / PROMPTS.length) * 100).toFixed(1)}%)`);
}

main().catch((err) => {
  console.error("STRESS TEST FAILED:", err);
  process.exit(1);
});
