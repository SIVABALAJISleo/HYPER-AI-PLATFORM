import { VirtualFileSystem, type VirtualFileMap } from "../sandbox/virtual-fs";

export interface ContextGraph {
  nodes: string[];
  edges: Record<string, string[]>;
}

export function buildContextGraph(files: VirtualFileMap): ContextGraph {
  const vfs = new VirtualFileSystem(files);
  const nodes = Object.keys(vfs.getAll()).sort();
  const edges: Record<string, string[]> = {};
  const importRe = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g;

  for (const file of nodes) {
    const content = vfs.read(file) || "";
    const deps = new Set<string>();
    if (/\.(tsx?|jsx?|mjs)$/.test(file)) {
      let m: RegExpExecArray | null;
      while ((m = importRe.exec(content)) !== null) {
        const spec = m[1];
        if (!spec || (!spec.startsWith(".") && !spec.startsWith("@/"))) continue;
        const resolved = vfs.resolveImport(file, spec);
        if (resolved) deps.add(resolved);
      }
    }
    edges[file] = Array.from(deps);
  }

  return { nodes, edges };
}

export function selectContextFiles(
  files: VirtualFileMap,
  seedFiles: string[],
  maxChars = 48_000
): VirtualFileMap {
  const graph = buildContextGraph(files);
  const selected = new Set<string>();
  const queue = [...seedFiles];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (selected.has(cur) || !files[cur]) continue;
    selected.add(cur);
    for (const dep of graph.edges[cur] || []) {
      if (!selected.has(dep)) queue.push(dep);
    }
  }

  const out: VirtualFileMap = {};
  let total = 0;
  for (const path of selected) {
    const content = files[path];
    if (total + content.length > maxChars && Object.keys(out).length > 0) break;
    out[path] = content;
    total += content.length;
  }
  return out;
}
