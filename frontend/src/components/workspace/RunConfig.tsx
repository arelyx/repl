import { useEffect, useState } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ApiError, errorMessage } from "@/lib/api";
import { fallbackRun, setRunCommand } from "@/lib/replitConfig";
import { replsApi } from "@/lib/repls";
import { useWorkspace } from "@/stores/workspace";

/** Reads .replit, or "" when it doesn't exist yet. */
async function readReplit(replId: string): Promise<string> {
  try {
    const f = await replsApi.readFile(replId, ".replit");
    if (f.encoding !== "utf-8") throw new Error(".replit isn't a text file");
    return f.content;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return "";
    throw e;
  }
}

/**
 * Chevron beside Run (editors only) that shows and edits the `run` command in
 * .replit. Only the `run` line changes; other keys and comments stay as they are.
 */
export function RunConfigButton({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const repl = useWorkspace((s) => s.repl)!;
  const files = useWorkspace((s) => s.files);
  const [value, setValue] = useState("");
  const [current, setCurrent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const fallback = fallbackRun(files);

  // Fetch the repl fresh on open: someone may have edited .replit since the page loaded.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    replsApi
      .get(repl.id)
      .then((r) => {
        if (cancelled) return;
        const ws = useWorkspace.getState();
        if (ws.repl?.id === r.id) ws.setRepl({ ...ws.repl, config: r.config });
        setCurrent(r.config?.run || null);
        setValue(r.config?.run ?? "");
      })
      .catch((e) => !cancelled && toast.error(`Couldn't read the run command: ${errorMessage(e)}`))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [open, repl.id]);

  const save = async (command: string | null) => {
    setSaving(true);
    try {
      const src = await readReplit(repl.id);
      const next = setRunCommand(src, command);
      if (next !== src) await replsApi.writeFile(repl.id, ".replit", next);
      const r = await replsApi.get(repl.id);
      const ws = useWorkspace.getState();
      if (ws.repl?.id === r.id) ws.setRepl({ ...ws.repl, config: r.config });
      if (!ws.files.some((f) => f.path === ".replit")) void ws.loadFiles();
      toast.success(command === null ? "Run uses the default command" : "Run command saved to .replit");
      onOpenChange(false);
    } catch (e) {
      toast.error(`Couldn't save .replit: ${errorMessage(e)}`);
    } finally {
      setSaving(false);
    }
  };

  const trimmed = value.trim();
  const dirty = trimmed !== (current ?? "");

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Configure run command" className="-ml-1 w-5 text-muted-foreground">
              <ChevronDown />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Configure run command</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-[min(26rem,calc(100vw-1rem))] space-y-3 p-3 text-sm">
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!saving && dirty) void save(trimmed || null);
          }}
        >
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="run-command">Run command</Label>
            <span className="text-xs text-muted-foreground">
              <code className="font-mono">run</code> in <code className="font-mono">.replit</code>
            </span>
          </div>
          <div className="relative">
            <Input
              id="run-command"
              autoFocus
              spellCheck={false}
              autoComplete="off"
              value={value}
              disabled={loading}
              placeholder={fallback?.command ?? 'e.g. python3 main.py'}
              onChange={(e) => setValue(e.target.value)}
              className="font-mono text-xs"
            />
            {loading && <Loader2 className="absolute top-2 right-2 size-4 animate-spin text-muted-foreground" />}
          </div>
          <p className="text-xs text-muted-foreground">
            {fallback ? (
              <>
                Without one, Run uses <code className="font-mono text-foreground">{fallback.command}</code> because{" "}
                <code className="font-mono">{fallback.file}</code> exists.
              </>
            ) : (
              <>Without one, Run only prints a hint: there is no main.py, index.js, Cargo.toml or other known entry file at the top level.</>
            )}{" "}
            It runs with <code className="font-mono">bash -lc</code> in the repl's folder, from the next Run on.
          </p>
          <div className="flex justify-end gap-2 pt-1">
            {current && (
              <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => void save(null)}>
                Use default
              </Button>
            )}
            <Button type="submit" size="sm" disabled={saving || loading || !dirty}>
              {saving && <Loader2 className="animate-spin" />} Save
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
