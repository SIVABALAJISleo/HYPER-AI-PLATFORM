export type VirtualFileMap = Record<string, string>;

export class VirtualFileSystem {
  private files: VirtualFileMap = {};
  private listeners = new Set<(files: VirtualFileMap) => void>();

  constructor(initialFiles: VirtualFileMap = {}) {
    for (const [path, content] of Object.entries(initialFiles)) {
      this.files[this.normalize(path)] = content;
    }
  }

  normalize(filePath: string): string {
    return filePath.replace(/\\/g, "/").replace(/^\/+/, "");
  }

  getAll(): VirtualFileMap {
    return { ...this.files };
  }

  read(filePath: string): string | undefined {
    return this.files[this.normalize(filePath)];
  }

  exists(filePath: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.files, this.normalize(filePath));
  }

  write(filePath: string, content: string): void {
    this.files[this.normalize(filePath)] = content;
    this.emit();
  }

  writeMany(entries: VirtualFileMap): void {
    for (const [path, content] of Object.entries(entries)) {
      this.files[this.normalize(path)] = content;
    }
    this.emit();
  }

  delete(filePath: string): boolean {
    const key = this.normalize(filePath);
    if (!this.exists(key)) return false;
    delete this.files[key];
    this.emit();
    return true;
  }

  resolveImport(importer: string, specifier: string): string | null {
    let target = specifier;
    if (specifier.startsWith("@/")) {
      target = `src/${specifier.slice(2)}`;
    } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
      const baseParts = this.normalize(importer).split("/").slice(0, -1);
      for (const seg of specifier.split("/")) {
        if (seg === "." || seg === "") continue;
        if (seg === "..") baseParts.pop();
        else baseParts.push(seg);
      }
      target = baseParts.join("/");
    } else {
      return null;
    }

    const candidates = [
      target,
      `${target}.tsx`,
      `${target}.ts`,
      `${target}.jsx`,
      `${target}.js`,
      `${target}.json`,
      `${target}.css`,
      `${target}/index.tsx`,
      `${target}/index.ts`,
      `${target}/index.jsx`,
      `${target}/index.js`,
    ];

    for (const candidate of candidates) {
      if (this.exists(candidate)) return candidate;
    }
    return null;
  }

  subscribe(listener: (files: VirtualFileMap) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    const snapshot = this.getAll();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
