import type * as EsbuildTypes from "esbuild-wasm";
import { VirtualFileSystem, type VirtualFileMap } from "./virtual-fs";
import { appendMissingPackages, detectMissingPackages, parsePackageJson, resolveCdnUrl } from "./npm-resolver";
import { buildIframeBridgeScript } from "./iframe-bridge";

export interface EsbuildCompileResult {
  ok: boolean;
  js: string;
  css: string;
  html: string;
  errors: Array<{ text: string; file?: string; line?: number; column?: number }>;
  addedPackages: string[];
  durationMs: number;
}

let initializedPromise: Promise<typeof EsbuildTypes> | null = null;

async function ensureEsbuildInitialized(): Promise<typeof EsbuildTypes> {
  if (!initializedPromise) {
    initializedPromise = (async () => {
      const isBrowser = typeof window !== "undefined";
      const esbuild = (isBrowser
        ? await import(/* webpackIgnore: true */ "esbuild-wasm/esm/browser.js")
        : await import(/* turbopackIgnore: true */ "esbuild-wasm")) as unknown as typeof EsbuildTypes;
      await esbuild.initialize(
        isBrowser
          ? { wasmURL: "https://unpkg.com/esbuild-wasm@0.28.2/esbuild.wasm", worker: true }
          : {}
      );
      return esbuild;
    })();
  }
  return initializedPromise;
}

function findEntryPoint(vfs: VirtualFileSystem): string {
  const candidates = [
    "src/main.tsx",
    "src/index.tsx",
    "src/App.tsx",
    "src/app/page.tsx",
    "index.tsx",
    "App.tsx",
  ];
  for (const c of candidates) {
    if (vfs.exists(c)) return c;
  }
  const firstTsx = Object.keys(vfs.getAll()).find((f) => /\.(tsx|jsx|ts|js)$/.test(f));
  return firstTsx || "src/App.tsx";
}

export async function compileVirtualApp(files: VirtualFileMap): Promise<EsbuildCompileResult> {
  const started = Date.now();
  const vfs = new VirtualFileSystem(files);
  const missing = detectMissingPackages(vfs);
  const addedPackages = appendMissingPackages(vfs, missing);
  const pkgJson = parsePackageJson(vfs);
  const entry = findEntryPoint(vfs);

  try {
    const esbuild = await ensureEsbuildInitialized();

    const plugin: EsbuildTypes.Plugin = {
      name: "hyper-vfs-plugin",
      setup(build) {
        build.onResolve({ filter: /.*/ }, (args) => {
          if (args.kind === "entry-point") {
            return { path: vfs.normalize(args.path), namespace: "vfs" };
          }
          if (args.path.startsWith(".") || args.path.startsWith("@/")) {
            const resolved = vfs.resolveImport(args.importer || entry, args.path);
            if (resolved) return { path: resolved, namespace: "vfs" };
            return { errors: [{ text: `Cannot resolve "${args.path}" from "${args.importer || entry}"` }] };
          }
          if (args.path.startsWith("http://") || args.path.startsWith("https://")) {
            return { path: args.path, external: true };
          }
          return { path: resolveCdnUrl(args.path, pkgJson), external: true };
        });

        build.onLoad({ filter: /.*/, namespace: "vfs" }, (args) => {
          const contents = vfs.read(args.path);
          if (contents === undefined) {
            return { errors: [{ text: `File not found in VFS: ${args.path}` }] };
          }
          const ext = args.path.split(".").pop()?.toLowerCase();
          const loader: EsbuildTypes.Loader =
            ext === "tsx"
              ? "tsx"
              : ext === "ts"
                ? "ts"
                : ext === "jsx"
                  ? "jsx"
                  : ext === "json"
                    ? "json"
                    : ext === "css"
                      ? "css"
                      : "js";
          return { contents, loader, resolveDir: args.path };
        });
      },
    };

    const result = await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      format: "esm",
      platform: "browser",
      jsx: "automatic",
      target: ["es2020"],
      plugins: [plugin],
    });

    let js = "";
    let css = "";
    for (const out of result.outputFiles || []) {
      if (out.path.endsWith(".css")) css += out.text;
      else js += out.text;
    }

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <script src="https://cdn.tailwindcss.com"></script>
  <style>${css}</style>
  ${buildIframeBridgeScript()}
</head>
<body>
  <div id="root"></div>
  <script type="module">${js}</script>
</body>
</html>`;

    return {
      ok: true,
      js,
      css,
      html,
      errors: [],
      addedPackages,
      durationMs: Date.now() - started,
    };
  } catch (err) {
    const esErr = err as { errors?: Array<{ text: string; location?: { file?: string; line?: number; column?: number } }> };
    const errors = (esErr.errors || [{ text: err instanceof Error ? err.message : String(err) }]).map((e) => ({
      text: e.text,
      file: e.location?.file,
      line: e.location?.line,
      column: e.location?.column,
    }));
    return {
      ok: false,
      js: "",
      css: "",
      html: "",
      errors,
      addedPackages,
      durationMs: Date.now() - started,
    };
  }
}

export async function compileProject(
  files: VirtualFileMap
): Promise<{ html: string; error: { text: string; file?: string; line?: number; column?: number } | null }> {
  const res = await compileVirtualApp(files);
  if (!res.ok) {
    return {
      html: "",
      error: res.errors[0] || { text: "Compilation failed" },
    };
  }
  return { html: res.html, error: null };
}
