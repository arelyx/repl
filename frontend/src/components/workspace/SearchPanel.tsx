import { useEffect, useMemo, useRef, useState } from "react";
import { CaseSensitive, ChevronRight, Loader2, Regex, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { errorMessage } from "@/lib/api";
import { replsApi } from "@/lib/repls";
import type { SearchMatch, SearchResult } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/stores/workspace";

const DEBOUNCE_MS = 300;

function Toggle({
  label,
  pressed,
  onChange,
  children,
}: {
  label: string;
  pressed: boolean;
  onChange: (v: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={pressed}
          onClick={() => onChange(!pressed)}
          className={cn(
            "flex size-5 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground",
            pressed && "bg-primary/20 text-foreground ring-1 ring-primary/60",
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Sidebar panel: text or regex search across the repl's files (GET /repls/{id}/search). */
export function SearchPanel({ active, focusKey }: { active: boolean; focusKey: number }) {
  const repl = useWorkspace((s) => s.repl)!;
  const fsEpoch = useWorkspace((s) => s.fsEpoch);
  const [query, setQuery] = useState("");
  const [regex, setRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [runKey, setRunKey] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!active) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [active, focusKey]);

  useEffect(() => {
    const q = query;
    if (!active) return; // hidden: keep the last results
    if (!q.trim()) {
      setResult(null);
      setError(null);
      setLoading(false);
      return;
    }
    const ctl = new AbortController();
    setLoading(true);
    const t = setTimeout(() => {
      replsApi
        .search(repl.id, q, { regex, caseSensitive }, ctl.signal)
        .then((r) => {
          setResult(r);
          setError(null);
          setCollapsed(new Set());
        })
        .catch((e) => {
          if (ctl.signal.aborted) return;
          setResult(null);
          setError(errorMessage(e));
        })
        .finally(() => !ctl.signal.aborted && setLoading(false));
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [active, repl.id, query, regex, caseSensitive, fsEpoch, runKey]);

  const groups = useMemo(() => {
    const map = new Map<string, SearchMatch[]>();
    for (const m of result?.matches ?? []) {
      if (!map.has(m.path)) map.set(m.path, []);
      map.get(m.path)!.push(m);
    }
    return [...map.entries()];
  }, [result]);

  const total = result?.matches.length ?? 0;
  const open = (m: SearchMatch) => useWorkspace.getState().openFileAt(m.path, m.line, m.col, m.match_len);

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-8 shrink-0 items-center px-2">
        <span className="text-xs font-semibold text-foreground">Search</span>
        {loading && <Loader2 className="ml-2 size-3 animate-spin text-muted-foreground" />}
      </div>
      <div className="shrink-0 space-y-1.5 px-2 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") setRunKey((k) => k + 1);
              if (e.key === "Escape") setQuery("");
            }}
            placeholder="Search files"
            aria-label="Search in files"
            spellCheck={false}
            maxLength={200}
            className="h-7 pr-[3.75rem] pl-7 text-xs"
          />
          <div className="absolute top-1/2 right-1 flex -translate-y-1/2 items-center gap-0.5">
            {query && (
              <button
                type="button"
                className="flex size-5 items-center justify-center text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setQuery("");
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
              >
                <X className="size-3.5" />
              </button>
            )}
            <Toggle label="Match case" pressed={caseSensitive} onChange={setCaseSensitive}>
              <CaseSensitive className="size-3.5" />
            </Toggle>
            <Toggle label="Regular expression" pressed={regex} onChange={setRegex}>
              <Regex className="size-3.5" />
            </Toggle>
          </div>
        </div>
        {error ? (
          <p className="text-xs text-fault">{error}</p>
        ) : result && query.trim() ? (
          <p className="text-[11px] text-muted-foreground" aria-live="polite">
            {total === 0
              ? "No results."
              : `${total}${result.truncated === "limit" ? "+" : ""} ${total === 1 ? "result" : "results"} in ${groups.length} ${groups.length === 1 ? "file" : "files"}`}
            {result.truncated === "limit" && ". Showing the first 500; narrow the search."}
            {result.truncated === "time" && ". The search ran out of time; results are partial."}
          </p>
        ) : null}
      </div>
      <ScrollArea className={cn("min-h-0 flex-1", loading && result && "opacity-60")}>
        <ul className="pb-2 text-xs" aria-label="Search results">
          {groups.map(([path, matches]) => {
            const isCollapsed = collapsed.has(path);
            const name = path.split("/").pop();
            const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
            return (
              <li key={path}>
                <button
                  className="flex h-6 w-full items-center gap-1 px-1.5 text-left hover:bg-accent/60"
                  aria-expanded={!isCollapsed}
                  title={path}
                  onClick={() =>
                    setCollapsed((s) => {
                      const next = new Set(s);
                      if (next.has(path)) next.delete(path);
                      else next.add(path);
                      return next;
                    })
                  }
                >
                  <ChevronRight className={cn("size-3 shrink-0 transition-transform", !isCollapsed && "rotate-90")} />
                  <span className="truncate font-medium text-foreground">{name}</span>
                  {dir && <span className="min-w-0 truncate text-muted-foreground">{dir}</span>}
                  <span className="ml-auto shrink-0 rounded-sm bg-muted px-1 tabular text-[10px] text-muted-foreground">
                    {matches.length}
                  </span>
                </button>
                {!isCollapsed && (
                  <ul>
                    {matches.map((m, i) => (
                      <li key={`${m.line}:${m.col}:${i}`}>
                        <button
                          className="flex w-full items-baseline gap-2 py-0.5 pr-2 pl-6 text-left hover:bg-accent/60"
                          title={`${path}:${m.line}:${m.col}`}
                          onClick={() => open(m)}
                        >
                          <span className="w-7 shrink-0 text-right tabular text-[10px] text-muted-foreground">{m.line}</span>
                          <span className="min-w-0 truncate font-mono text-[11px] whitespace-pre text-muted-foreground">
                            {m.text.slice(0, m.match_start)}
                            <mark className="rounded-[2px] bg-ignition/30 text-foreground">
                              {m.text.slice(m.match_start, m.match_start + m.match_len)}
                            </mark>
                            {m.text.slice(m.match_start + m.match_len)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
        {!query.trim() && (
          <p className="px-3 text-xs text-muted-foreground">
            Searches text files in this repl, skipping .git, node_modules, build output, binaries and files over 1 MB.
          </p>
        )}
      </ScrollArea>
    </div>
  );
}
