export interface PlanBlock {
  index: number;
  kind: "heading" | "paragraph";
  text: string;
}

export interface PlanVersionEntry {
  id: string;
  label: string;
  text: string;
  createdAt: string;
}

export function parsePlanBlocks(markdown: string): PlanBlock[] {
  const normalized = markdown.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const rawChunks = normalized.split(/\n{2,}/);
  const blocks: PlanBlock[] = [];

  for (const chunk of rawChunks) {
    const lines = chunk.split("\n");
    const first = lines[0]?.trim() || "";

    if (/^#{1,4}\s+/.test(first) && lines.length > 1) {
      blocks.push({ index: blocks.length, kind: "heading", text: first });
      const rest = lines.slice(1).join("\n").trim();
      if (rest) {
        blocks.push({ index: blocks.length, kind: "paragraph", text: rest });
      }
      continue;
    }

    blocks.push({
      index: blocks.length,
      kind: /^#{1,4}\s+/.test(first) ? "heading" : "paragraph",
      text: chunk.trim(),
    });
  }

  return blocks;
}

export function buildTargetedPlanRevisionPrompt(
  currentPlanText: string,
  commentsByBlock: Record<number, string>,
  extraInstruction?: string
): string {
  const blocks = parsePlanBlocks(currentPlanText);
  const annotated = Object.entries(commentsByBlock)
    .map(([idxStr, note]) => {
      const idx = Number(idxStr);
      const block = blocks.find((b) => b.index === idx);
      const cleanNote = note.trim();
      if (!block || !cleanNote) return null;
      return `Target section/paragraph:\n> ${block.text.replace(/\n/g, "\n> ")}\nRequested revision: ${cleanNote}`;
    })
    .filter((x): x is string => Boolean(x));

  return [
    "Revise the architectural plan below based strictly on the highlighted paragraph feedback.",
    "Preserve approved sections and update only the sections referenced below. Return a complete updated Markdown plan.",
    "",
    ...annotated,
    extraInstruction?.trim() ? `Additional instruction: ${extraInstruction.trim()}` : "",
    "",
    "Current plan baseline:",
    currentPlanText,
  ]
    .filter(Boolean)
    .join("\n");
}
