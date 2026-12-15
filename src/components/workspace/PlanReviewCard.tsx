"use client";

import * as React from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ListTodo,
  MessageSquarePlus,
  Pencil,
  Redo2,
  Send,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import {
  buildTargetedPlanRevisionPrompt,
  parsePlanBlocks,
  type PlanVersionEntry,
} from "@/lib/plan-review";
import { cn } from "@/lib/utils";

export interface PlanReviewCardProps {
  projectId: string;
  planKey: string;
  initialText: string;
  /** All plan texts generated up to this point in the session so user can flip across revisions. */
  sessionPlanTexts?: string[];
  isBuilding: boolean;
  onApprovePlan: (planText: string) => void;
  onRevisePlan: (revisionPrompt: string) => void;
}

const STORAGE_PREFIX = "hyper:plan-history:";

function makeVersionLabel(index: number, custom?: string): string {
  return custom || `v${index + 1}`;
}

export function PlanReviewCard({
  projectId,
  planKey,
  initialText,
  sessionPlanTexts,
  isBuilding,
  onApprovePlan,
  onRevisePlan,
}: PlanReviewCardProps) {
  const storageKey = `${STORAGE_PREFIX}${projectId}:${planKey}`;

  const seedHistory = React.useMemo<PlanVersionEntry[]>(() => {
    const baseTexts =
      sessionPlanTexts && sessionPlanTexts.length > 0
        ? sessionPlanTexts
        : [initialText];
    return baseTexts.map((txt, idx) => ({
      id: `seed-${idx}`,
      label: makeVersionLabel(idx),
      text: txt,
      createdAt: new Date().toISOString(),
    }));
  }, [initialText, sessionPlanTexts]);

  const [history, setHistory] = React.useState<PlanVersionEntry[]>(seedHistory);
  const [cursor, setCursor] = React.useState<number>(Math.max(0, seedHistory.length - 1));
  const [selectedBlock, setSelectedBlock] = React.useState<number | null>(null);
  const [comments, setComments] = React.useState<Record<number, string>>({});
  const [draftComment, setDraftComment] = React.useState("");
  const [editingBlock, setEditingBlock] = React.useState<number | null>(null);
  const [draftBlockText, setDraftBlockText] = React.useState("");

  // Load persisted edits/history cleanly on mount
  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { history?: PlanVersionEntry[]; cursor?: number };
      if (Array.isArray(parsed.history) && parsed.history.length > 0) {
        const merged = [...parsed.history];
        if (!merged.some((v) => v.text === initialText)) {
          merged.push({
            id: `ai-${merged.length}`,
            label: makeVersionLabel(merged.length, "AI Revision"),
            text: initialText,
            createdAt: new Date().toISOString(),
          });
        }
        setHistory(merged);
        const nextCursor =
          typeof parsed.cursor === "number" && parsed.cursor >= 0 && parsed.cursor < merged.length
            ? parsed.cursor
            : merged.length - 1;
        setCursor(nextCursor);
      }
    } catch {
      // ignore storage failures
    }
  }, [storageKey, initialText]);

  React.useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({ history, cursor }));
    } catch {
      // ignore quota failures
    }
  }, [storageKey, history, cursor]);

  const safeCursor = Math.min(Math.max(cursor, 0), Math.max(history.length - 1, 0));
  const activeEntry = history[safeCursor] ?? {
    id: "current",
    label: "v1",
    text: initialText,
    createdAt: new Date().toISOString(),
  };

  const blocks = React.useMemo(() => parsePlanBlocks(activeEntry.text), [activeEntry.text]);
  const commentCount = Object.values(comments).filter((c) => c.trim().length > 0).length;

  const pushNewVersion = (nextText: string, label?: string) => {
    if (nextText.trim() === activeEntry.text.trim()) return;
    const truncated = history.slice(0, safeCursor + 1);
    const nextHistory: PlanVersionEntry[] = [
      ...truncated,
      {
        id: `edit-${Date.now()}`,
        label: label || makeVersionLabel(truncated.length),
        text: nextText,
        createdAt: new Date().toISOString(),
      },
    ];
    setHistory(nextHistory);
    setCursor(nextHistory.length - 1);
  };

  const openCommentForBlock = (idx: number) => {
    setEditingBlock(null);
    if (selectedBlock === idx) {
      setSelectedBlock(null);
      return;
    }
    setSelectedBlock(idx);
    setDraftComment(comments[idx] ?? "");
  };

  const saveBlockComment = (idx: number) => {
    const trimmed = draftComment.trim();
    setComments((prev) => {
      const next = { ...prev };
      if (!trimmed) delete next[idx];
      else next[idx] = trimmed;
      return next;
    });
    setSelectedBlock(null);
    setDraftComment("");
  };

  const startInlineEdit = (idx: number, currentText: string) => {
    setSelectedBlock(null);
    setEditingBlock(idx);
    setDraftBlockText(currentText);
  };

  const commitInlineEdit = (idx: number) => {
    const trimmed = draftBlockText.trim();
    if (!trimmed) {
      setEditingBlock(null);
      return;
    }
    const nextBlocks = blocks.map((b) => (b.index === idx ? trimmed : b.text));
    pushNewVersion(nextBlocks.join("\n\n"), `Edited v${history.length + 1}`);
    setEditingBlock(null);
  };

  const handleSubmitRevision = () => {
    if (commentCount === 0 || isBuilding) return;
    const prompt = buildTargetedPlanRevisionPrompt(activeEntry.text, comments);
    onRevisePlan(prompt);
    setComments({});
    setSelectedBlock(null);
  };

  return (
    <div className="rounded-2xl border border-violet-500/30 bg-violet-500/[0.04] p-4 space-y-3">
      {/* Header + Plan Version Undo/Redo Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-violet-500/20 pb-2.5">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-violet-700 dark:text-violet-300">
          <ListTodo className="size-3.5" />
          Architectural Plan · Click any paragraph to comment
        </span>

        <div className="flex items-center gap-1 text-[11px]">
          <button
            type="button"
            title="Undo plan change"
            disabled={safeCursor <= 0}
            onClick={() => setCursor((c) => Math.max(0, c - 1))}
            className="inline-flex h-6 items-center gap-1 rounded-md border border-violet-500/25 bg-background/80 px-1.5 text-ink-2 transition-colors hover:bg-violet-500/10 disabled:opacity-35"
          >
            <Undo2 className="size-3" />
          </button>
          <button
            type="button"
            title="Redo plan change"
            disabled={safeCursor >= history.length - 1}
            onClick={() => setCursor((c) => Math.min(history.length - 1, c + 1))}
            className="inline-flex h-6 items-center gap-1 rounded-md border border-violet-500/25 bg-background/80 px-1.5 text-ink-2 transition-colors hover:bg-violet-500/10 disabled:opacity-35"
          >
            <Redo2 className="size-3" />
          </button>
          <span className="mx-0.5 h-3.5 w-px bg-violet-500/20" />
          <button
            type="button"
            title="Previous saved plan version"
            disabled={safeCursor <= 0}
            onClick={() => setCursor((c) => Math.max(0, c - 1))}
            className="inline-flex size-6 items-center justify-center rounded-md border border-violet-500/25 bg-background/80 text-ink-2 hover:bg-violet-500/10 disabled:opacity-35"
          >
            <ChevronLeft className="size-3.5" />
          </button>
          <span className="px-1.5 font-mono text-[11px] font-medium text-violet-700 dark:text-violet-300">
            {activeEntry.label} ({safeCursor + 1}/{history.length})
          </span>
          <button
            type="button"
            title="Next saved plan version"
            disabled={safeCursor >= history.length - 1}
            onClick={() => setCursor((c) => Math.min(history.length - 1, c + 1))}
            className="inline-flex size-6 items-center justify-center rounded-md border border-violet-500/25 bg-background/80 text-ink-2 hover:bg-violet-500/10 disabled:opacity-35"
          >
            <ChevronRight className="size-3.5" />
          </button>
        </div>
      </div>

      {/* Interactive Selectable Paragraph Blocks */}
      <div className="space-y-1.5">
        {blocks.map((block) => {
          const note = comments[block.index];
          const isCommentOpen = selectedBlock === block.index;
          const isEditing = editingBlock === block.index;

          if (block.kind === "heading") {
            const headingText = block.text.replace(/^#{1,4}\s+/, "");
            return (
              <h4
                key={block.index}
                className="pt-2 text-xs font-semibold tracking-wide uppercase text-violet-700 dark:text-violet-300"
              >
                {headingText}
              </h4>
            );
          }

          return (
            <div
              key={block.index}
              className={cn(
                "group relative rounded-xl border px-3 py-2 text-[13px] leading-relaxed transition-colors",
                note || isCommentOpen
                  ? "border-violet-500/45 bg-violet-500/[0.08]"
                  : "border-transparent hover:border-violet-500/25 hover:bg-background/60"
              )}
            >
              {isEditing ? (
                <div className="space-y-2">
                  <textarea
                    value={draftBlockText}
                    onChange={(e) => setDraftBlockText(e.target.value)}
                    rows={3}
                    className="w-full rounded-lg border border-violet-500/35 bg-background px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-violet-500"
                  />
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditingBlock(null)}
                      className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] text-ink-3 hover:bg-muted"
                    >
                      <X className="size-3" /> Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => commitInlineEdit(block.index)}
                      className="inline-flex items-center gap-1 rounded-md bg-violet-600 px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90"
                    >
                      <Check className="size-3" /> Save edit
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => openCommentForBlock(block.index)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openCommentForBlock(block.index);
                    }
                  }}
                  className="cursor-pointer pr-14 whitespace-pre-wrap text-ink-2 outline-none"
                >
                  {block.text}
                </div>
              )}

              {!isEditing && (
                <div className="absolute right-2 top-2 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                  <button
                    type="button"
                    title="Edit paragraph locally"
                    onClick={(e) => {
                      e.stopPropagation();
                      startInlineEdit(block.index, block.text);
                    }}
                    className="inline-flex size-6 items-center justify-center rounded-md border border-hairline bg-background text-ink-3 hover:text-ink"
                  >
                    <Pencil className="size-3" />
                  </button>
                  <button
                    type="button"
                    title="Leave targeted revision comment"
                    onClick={(e) => {
                      e.stopPropagation();
                      openCommentForBlock(block.index);
                    }}
                    className="inline-flex size-6 items-center justify-center rounded-md border border-hairline bg-background text-violet-600 hover:bg-violet-500/10"
                  >
                    <MessageSquarePlus className="size-3" />
                  </button>
                </div>
              )}

              {/* Saved targeted comment chip */}
              {note && !isCommentOpen && (
                <div className="mt-2 flex items-start justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-900 dark:text-amber-200">
                  <span>
                    <strong className="font-semibold">Note:</strong> {note}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setComments((prev) => {
                        const next = { ...prev };
                        delete next[block.index];
                        return next;
                      })
                    }
                    className="text-amber-700 hover:text-amber-950 dark:text-amber-300"
                    title="Remove note"
                  >
                    <Trash2 className="size-3" />
                  </button>
                </div>
              )}

              {/* Inline targeted comment composer */}
              {isCommentOpen && (
                <div className="mt-2 space-y-1.5 rounded-lg border border-violet-500/35 bg-background p-2">
                  <textarea
                    value={draftComment}
                    onChange={(e) => setDraftComment(e.target.value)}
                    placeholder="Comment on this highlighted paragraph (e.g. 'Use Postgres RLS instead of client filter')..."
                    rows={2}
                    autoFocus
                    className="w-full resize-none bg-transparent text-xs outline-none placeholder:text-ink-4"
                  />
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedBlock(null)}
                      className="rounded-md px-2 py-1 text-[11px] text-ink-3 hover:bg-muted"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => saveBlockComment(block.index)}
                      className="inline-flex items-center gap-1 rounded-md bg-violet-600 px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90"
                    >
                      Save comment
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Actions Footer:Targeted Revision + Approve & Build */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-violet-500/20 pt-3">
        <span className="text-xs text-ink-3">
          {commentCount > 0
            ? `${commentCount} highlighted paragraph note${commentCount === 1 ? "" : "s"} ready for revision`
            : "Click any paragraph to leave targeted feedback, edit inline, or approve."}
        </span>

        <div className="flex flex-wrap items-center gap-2">
          {commentCount > 0 && (
            <button
              type="button"
              disabled={isBuilding}
              onClick={handleSubmitRevision}
              className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/40 bg-background px-3 py-1.5 text-xs font-semibold text-violet-700 transition-colors hover:bg-violet-500/10 disabled:opacity-50 dark:text-violet-300"
            >
              <Send className="size-3" />
              Revise Plan ({commentCount})
            </button>
          )}
          <button
            type="button"
            disabled={isBuilding}
            onClick={() => onApprovePlan(activeEntry.text)}
            className="inline-flex items-center gap-1.5 rounded-full bg-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <Sparkles className="size-3.5" />
            Approve &amp; Build
          </button>
        </div>
      </div>
    </div>
  );
}
