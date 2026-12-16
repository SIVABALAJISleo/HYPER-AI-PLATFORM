export interface InlineLinkPreview {
  url: string;
  provider: "figma" | "github" | "notion" | "google-docs" | "miro" | "generic";
  title: string;
}

export function parseInlineLinkPreviews(text: string): InlineLinkPreview[] {
  const urlRe = /https?:\/\/[^\s)]+/g;
  const matches = text.match(urlRe) || [];
  return matches.map((url): InlineLinkPreview => {
    if (url.includes("figma.com")) return { url, provider: "figma", title: "Figma Design File" };
    if (url.includes("github.com")) return { url, provider: "github", title: "GitHub Repository" };
    if (url.includes("notion.so")) return { url, provider: "notion", title: "Notion Document" };
    if (url.includes("docs.google.com")) return { url, provider: "google-docs", title: "Google Doc" };
    if (url.includes("miro.com")) return { url, provider: "miro", title: "Miro Board" };
    return { url, provider: "generic", title: url };
  });
}
