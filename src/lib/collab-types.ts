export interface CursorLocation {
  activeFile: string | null;
  cursorLine: number | null;
  cursorColumn: number | null;
  selectionEndLine: number | null;
  selectionEndColumn: number | null;
}

export interface ActiveEditorPresence extends CursorLocation {
  userId: string;
  userName: string;
  userRole: string;
  activeTab: string;
  cursorColor: string;
  isPrompting: boolean;
  isSelf: boolean;
  lastSeenAt: string;
}

export interface RemoteDraftEntry {
  path: string;
  content: string;
  authorUserId: string;
  authorName: string;
  updatedAt: number;
}
