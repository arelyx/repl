import type { FileNode } from "@/lib/types";

/**
 * Run commands the agent falls back to when .replit has no `run`, checked in
 * order against the repl's top-level entries. Keep in sync with FALLBACKS in
 * runner/agent/agent.py.
 */
const FALLBACKS: [string, string][] = [
  ["main.py", "python3 main.py"],
  ["index.js", "node index.js"],
  ["main.js", "node main.js"],
  ["index.ts", "tsx index.ts"],
  ["main.ts", "tsx main.ts"],
  ["Main.java", "javac Main.java && java Main"],
  ["main.kt", "kotlinc main.kt -include-runtime -d main.jar 2>/dev/null && java -jar main.jar"],
  ["main.c", "gcc -o main main.c -lm && ./main"],
  ["main.cpp", "g++ -std=c++17 -o main main.cpp && ./main"],
  ["Cargo.toml", "cargo run -q"],
  ["go.mod", "go run ."],
  ["main.go", "go run main.go"],
  ["main.rb", "ruby main.rb"],
  ["index.php", "php index.php"],
  ["main.php", "php main.php"],
  ["main.lua", "lua main.lua"],
  ["main.pl", "perl main.pl"],
  ["main.sh", "bash main.sh"],
  ["main.hs", "runghc main.hs"],
  ["main.r", "Rscript main.r"],
  ["main.R", "Rscript main.R"],
  ["index.html", "python3 -m http.server 8000 --bind 0.0.0.0"],
  ["package.json", "npm start"],
];

/** What Run does without a `run` key: the first fallback whose file exists, or null. */
export function fallbackRun(files: FileNode[]): { file: string; command: string } | null {
  const top = new Set(files.filter((f) => !f.path.includes("/")).map((f) => f.path));
  for (const [file, command] of FALLBACKS) if (top.has(file)) return { file, command };
  return null;
}

/** A TOML basic string. JSON's escapes are all valid TOML; TOML also forbids a raw DEL. */
export function tomlString(s: string): string {
  return JSON.stringify(s).replace(/\u007f/g, "\\u007F");
}

/** Index just past the end of the line containing `i` (after its newline). */
function nextLine(src: string, i: number): number {
  const nl = src.indexOf("\n", i);
  return nl === -1 ? src.length : nl + 1;
}

/**
 * End of the TOML value starting at `p`: the newline (or comment) that ends it
 * at bracket depth 0, skipping strings, multi-line strings, arrays and inline
 * tables. Trailing spaces before a comment are not part of the value.
 */
function valueEnd(src: string, p: number): number {
  const n = src.length;
  let depth = 0;
  const backOff = (k: number) => {
    while (k > p && (src[k - 1] === " " || src[k - 1] === "\t" || src[k - 1] === "\r")) k--;
    return k;
  };
  while (p < n) {
    const c = src[p];
    if (src.startsWith('"""', p)) {
      let k = p + 3;
      while (k < n && !src.startsWith('"""', k)) k += src[k] === "\\" ? 2 : 1;
      p = Math.min(n, k + 3);
      while (src[p] === '"') p++; // up to two quotes may end the content
    } else if (src.startsWith("'''", p)) {
      const k = src.indexOf("'''", p + 3);
      p = k === -1 ? n : k + 3;
      while (src[p] === "'") p++;
    } else if (c === '"') {
      let k = p + 1;
      while (k < n && src[k] !== '"' && src[k] !== "\n") k += src[k] === "\\" ? 2 : 1;
      p = k + 1;
    } else if (c === "'") {
      let k = p + 1;
      while (k < n && src[k] !== "'" && src[k] !== "\n") k++;
      p = k + 1;
    } else if (c === "[" || c === "{") {
      depth++;
      p++;
    } else if (c === "]" || c === "}") {
      depth = Math.max(0, depth - 1);
      p++;
    } else if (c === "#") {
      if (depth === 0) return backOff(p);
      p = src.indexOf("\n", p);
      if (p === -1) return n;
    } else if (c === "\n") {
      if (depth === 0) return backOff(p);
      p++;
    } else p++;
  }
  return Math.min(n, backOff(p));
}

const KEY_LINE = /^((?:[A-Za-z0-9_-]+|"[^"\n]*"|'[^'\n]*')(?:[ \t]*\.[ \t]*(?:[A-Za-z0-9_-]+|"[^"\n]*"|'[^'\n]*'))*)[ \t]*=[ \t]*/;

/** Where the top-level `run = ...` entry is: from its line start to the end of its value. */
function findRun(src: string): { start: number; end: number } | null {
  let i = 0;
  while (i < src.length) {
    let j = i;
    while (src[j] === " " || src[j] === "\t") j++;
    const c = src[j];
    if (c === "[") return null; // first table: top-level keys are over
    const m = c === undefined || c === "\n" || c === "\r" || c === "#" ? null : KEY_LINE.exec(src.slice(j, j + 512));
    if (!m) {
      i = nextLine(src, j);
      continue;
    }
    const key = m[1].replace(/^["']|["']$/g, "");
    const end = valueEnd(src, j + m[0].length);
    if (key === "run") return { start: i, end };
    i = nextLine(src, end);
  }
  return null;
}

/**
 * Sets (or with null, removes) the top-level `run` key in a .replit file,
 * leaving every other line, comment and table as it was.
 */
export function setRunCommand(src: string, command: string | null): string {
  const at = findRun(src);
  if (command === null) {
    if (!at) return src;
    return src.slice(0, at.start) + src.slice(nextLine(src, at.end));
  }
  const line = `run = ${tomlString(command)}`;
  if (at) return src.slice(0, at.start) + line + src.slice(at.end);
  // New key: top-level keys must come before any table, so put it first.
  return `${line}\n${src}`;
}
