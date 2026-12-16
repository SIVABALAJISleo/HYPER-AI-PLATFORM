import * as Y from "yjs";

export interface YjsRoomHandle {
  doc: Y.Doc;
  getText: (filePath: string) => Y.Text;
  applyUpdate: (update: Uint8Array) => void;
  encodeState: () => Uint8Array;
  destroy: () => void;
}

export function createYjsProjectRoom(initialFiles: Record<string, string> = {}): YjsRoomHandle {
  const doc = new Y.Doc();
  const filesMap = doc.getMap<Y.Text>("files");

  doc.transact(() => {
    for (const [path, content] of Object.entries(initialFiles)) {
      const yText = new Y.Text();
      yText.insert(0, content);
      filesMap.set(path, yText);
    }
  });

  return {
    doc,
    getText(filePath: string): Y.Text {
      let existing = filesMap.get(filePath);
      if (!existing) {
        existing = new Y.Text();
        filesMap.set(filePath, existing);
      }
      return existing;
    },
    applyUpdate(update: Uint8Array): void {
      Y.applyUpdate(doc, update);
    },
    encodeState(): Uint8Array {
      return Y.encodeStateAsUpdate(doc);
    },
    destroy(): void {
      doc.destroy();
    },
  };
}
