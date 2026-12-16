import { compileVirtualApp } from "./esbuild-runtime";
import type { VirtualFileMap } from "./virtual-fs";

if (typeof self !== "undefined" && typeof self.addEventListener === "function") {
  self.addEventListener("message", async (event: MessageEvent<{ id: string; files: VirtualFileMap }>) => {
    const { id, files } = event.data;
    const result = await compileVirtualApp(files);
    self.postMessage({ id, result });
  });
}
