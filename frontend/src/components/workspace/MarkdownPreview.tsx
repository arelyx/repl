import { useMemo } from "react";
import DOMPurify, { type Config } from "dompurify";
import { marked } from "marked";
import { useWorkspace } from "@/stores/workspace";

// Repls can be public and edited by other people, so the rendered HTML is
// sanitized: no scripts, event handlers, styles or forms. Inline styles are
// dropped too, so a README can't lay a fixed overlay over the workspace.
const PURIFY: Config = {
  USE_PROFILES: { html: true },
  FORBID_TAGS: ["style", "form", "button", "select", "textarea"],
  FORBID_ATTR: ["style"],
};

const ABSOLUTE = /^[a-z][a-z0-9+.-]*:/i;

let hooked = false;
function installHooks() {
  if (hooked) return;
  hooked = true;
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A" && ABSOLUTE.test(node.getAttribute("href") ?? "")) {
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer nofollow");
    }
    // Task-list checkboxes are the only inputs markdown needs; keep them inert.
    if (node.tagName === "INPUT") {
      if (node.getAttribute("type") !== "checkbox") node.remove();
      else node.setAttribute("disabled", "");
    }
  });
}

export function renderMarkdown(text: string): string {
  installHooks();
  const html = marked.parse(text, { async: false, gfm: true });
  return DOMPurify.sanitize(html, PURIFY);
}

/** Resolves a relative link in `fromPath`'s folder to a repl path, or null if it leaves the repl. */
function resolveRelative(fromPath: string, href: string): string | null {
  const clean = decodeURIComponent(href.split(/[?#]/)[0]);
  if (!clean) return null;
  const parts = clean.startsWith("/") ? [] : fromPath.split("/").slice(0, -1);
  for (const seg of clean.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join("/") || null;
}

/** Rendered, sanitized view of a markdown file. Relative links open the file in the workspace. */
export default function MarkdownPreview({ text, path }: { text: string; path: string }) {
  const html = useMemo(() => renderMarkdown(text), [text]);

  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const a = (e.target as HTMLElement).closest("a");
    const href = a?.getAttribute("href");
    if (!a || !href || ABSOLUTE.test(href) || href.startsWith("//")) return;
    e.preventDefault();
    if (href.startsWith("#")) {
      document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView({ block: "start" });
      return;
    }
    let target: string | null = null;
    try {
      target = resolveRelative(path, href);
    } catch {
      /* malformed escape */
    }
    const ws = useWorkspace.getState();
    if (target && ws.files.some((f) => f.path === target && f.type === "file")) ws.openFile(target);
  };

  return (
    <div className="h-full overflow-auto bg-background" aria-label={`Preview of ${path}`} role="document">
      {/* eslint-disable-next-line react/no-danger -- sanitized above */}
      <div className="md-preview mx-auto max-w-3xl px-6 py-5" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
