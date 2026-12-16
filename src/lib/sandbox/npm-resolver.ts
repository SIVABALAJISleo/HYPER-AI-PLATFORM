import type { VirtualFileSystem } from "./virtual-fs";

export interface PackageJson {
  name?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

const BUILTIN_IGNORE = new Set([
  "react",
  "react-dom",
  "next",
  "node:crypto",
  "node:fs",
  "node:path",
]);

export function parsePackageJson(vfs: VirtualFileSystem): PackageJson {
  const raw = vfs.read("package.json");
  if (!raw) return { dependencies: {} };
  try {
    return JSON.parse(raw) as PackageJson;
  } catch {
    return { dependencies: {} };
  }
}

export function extractPackageName(specifier: string): string {
  if (specifier.startsWith("@")) {
    const [scope, name] = specifier.split("/");
    return scope && name ? `${scope}/${name}` : specifier;
  }
  return specifier.split("/")[0] || specifier;
}

export function resolveCdnUrl(specifier: string, pkgJson: PackageJson): string {
  const pkgName = extractPackageName(specifier);
  const version =
    pkgJson.dependencies?.[pkgName] ||
    pkgJson.devDependencies?.[pkgName] ||
    "latest";
  const cleanVersion = version.replace(/^[\^~>=<]+/, "") || "latest";
  const subpath = specifier.slice(pkgName.length);
  return `https://esm.sh/${pkgName}@${cleanVersion}${subpath}`;
}

export function detectMissingPackages(vfs: VirtualFileSystem): string[] {
  const pkgJson = parsePackageJson(vfs);
  const declared = new Set([
    ...Object.keys(pkgJson.dependencies || {}),
    ...Object.keys(pkgJson.devDependencies || {}),
  ]);
  const missing = new Set<string>();
  const importRegex = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']|require\(\s*["']([^"']+)["']\s*\)/g;

  for (const [filePath, content] of Object.entries(vfs.getAll())) {
    if (!/\.(tsx?|jsx?|mjs)$/.test(filePath)) continue;
    let match: RegExpExecArray | null;
    while ((match = importRegex.exec(content)) !== null) {
      const spec = match[1] || match[2];
      if (!spec || spec.startsWith(".") || spec.startsWith("@/") || spec.startsWith("http")) {
        continue;
      }
      const pkgName = extractPackageName(spec);
      if (!BUILTIN_IGNORE.has(pkgName) && !declared.has(pkgName)) {
        missing.add(pkgName);
      }
    }
  }

  return Array.from(missing).sort();
}

export function appendMissingPackages(vfs: VirtualFileSystem, packages: string[]): string[] {
  if (packages.length === 0) return [];
  const pkgJson = parsePackageJson(vfs);
  const deps = { ...(pkgJson.dependencies || {}) };
  const added: string[] = [];
  for (const pkg of packages) {
    if (!deps[pkg]) {
      deps[pkg] = "latest";
      added.push(pkg);
    }
  }
  if (added.length > 0) {
    vfs.write(
      "package.json",
      JSON.stringify({ ...pkgJson, dependencies: deps }, null, 2) + "\n"
    );
  }
  return added;
}
