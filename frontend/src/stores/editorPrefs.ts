import { create } from "zustand";

export type RenderWhitespace = "none" | "selection" | "all";

export interface EditorPrefs {
  fontSize: number;
  wordWrap: boolean;
  minimap: boolean;
  tabSize: number;
  renderWhitespace: RenderWhitespace;
}

export const FONT_SIZE_MIN = 10;
export const FONT_SIZE_MAX = 24;
export const TAB_SIZES = [2, 4, 8] as const;

export const isMarkdown = (path: string | null | undefined) => !!path && /\.(md|markdown)$/i.test(path);

export const DEFAULT_PREFS: EditorPrefs = {
  fontSize: 13,
  wordWrap: false,
  minimap: false,
  tabSize: 4,
  renderWhitespace: "selection",
};

const STORAGE_KEY = "repl.editorPrefs";

const clampFont = (n: number) => Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, Math.round(n)));

/** Reads saved prefs, keeping only well-formed fields. Storage can be missing or throw (private mode, blocked cookies). */
function load(): EditorPrefs {
  const prefs = { ...DEFAULT_PREFS };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return prefs;
    const v = JSON.parse(raw) as Partial<Record<keyof EditorPrefs, unknown>>;
    if (typeof v.fontSize === "number" && Number.isFinite(v.fontSize)) prefs.fontSize = clampFont(v.fontSize);
    if (typeof v.wordWrap === "boolean") prefs.wordWrap = v.wordWrap;
    if (typeof v.minimap === "boolean") prefs.minimap = v.minimap;
    if (typeof v.tabSize === "number" && (TAB_SIZES as readonly number[]).includes(v.tabSize)) prefs.tabSize = v.tabSize;
    if (v.renderWhitespace === "none" || v.renderWhitespace === "selection" || v.renderWhitespace === "all")
      prefs.renderWhitespace = v.renderWhitespace;
  } catch {
    /* unreadable storage: defaults */
  }
  return prefs;
}

function save(prefs: EditorPrefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* storage full or blocked: prefs last for this tab only */
  }
}

interface EditorPrefsState extends EditorPrefs {
  /** Whether the settings popover is open (not persisted). */
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  /** Markdown files show a rendered preview beside (or, on phones, instead of) the editor. Not persisted. */
  mdPreview: boolean;
  toggleMdPreview: () => void;
  update: (patch: Partial<EditorPrefs>) => void;
  bumpFontSize: (delta: number) => void;
  reset: () => void;
}

const pick = (s: EditorPrefs): EditorPrefs => ({
  fontSize: s.fontSize,
  wordWrap: s.wordWrap,
  minimap: s.minimap,
  tabSize: s.tabSize,
  renderWhitespace: s.renderWhitespace,
});

/** Per-browser editor preferences, applied live to every open Monaco editor. */
export const useEditorPrefs = create<EditorPrefsState>((set, get) => ({
  ...load(),
  settingsOpen: false,
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  mdPreview: false,
  toggleMdPreview: () => set((s) => ({ mdPreview: !s.mdPreview })),
  update: (patch) => {
    const next = { ...pick(get()), ...patch };
    next.fontSize = clampFont(next.fontSize);
    set(next);
    save(next);
  },
  bumpFontSize: (delta) => get().update({ fontSize: get().fontSize + delta }),
  reset: () => {
    set(DEFAULT_PREFS);
    save(DEFAULT_PREFS);
  },
}));

// Keep tabs in sync when another tab changes the prefs.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY) useEditorPrefs.setState(load());
  });
}
