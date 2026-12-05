import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Eye, EyeOff, KeyRound, Loader2, Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/api";
import { replsApi } from "@/lib/repls";
import type { Secret } from "@/lib/types";
import { cn } from "@/lib/utils";
import { canEdit, useWorkspace } from "@/stores/workspace";

// Same rule as the backend (services/secrets.py): a valid shell variable name.
const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const MASK = "••••••••";

function keyProblem(key: string): string | null {
  if (!key) return null;
  if (/^[0-9]/.test(key)) return "Names can't start with a digit.";
  if (key.length > 128) return "Names are at most 128 characters.";
  if (!KEY_RE.test(key)) return "Use letters, digits and _ only.";
  return null;
}

export function SecretsPanel({ active }: { active: boolean }) {
  const repl = useWorkspace((s) => s.repl)!;
  const editable = canEdit(repl);
  const [secrets, setSecrets] = useState<Secret[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");
  const [adding, setAdding] = useState(false);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<{ key: string; value: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setSecrets(await replsApi.secrets(repl.id));
      setLoadError(null);
    } catch (e) {
      setLoadError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [repl.id]);

  useEffect(() => {
    if (active && editable) void load();
  }, [active, editable, load]);

  // Values stay on screen only while the panel is open.
  useEffect(() => {
    if (!active) {
      setRevealed(new Set());
      setEditing(null);
    }
  }, [active]);

  const save = async (key: string, value: string) => {
    const res = await replsApi.putSecret(repl.id, key, value);
    setSecrets((list) => {
      const rest = (list ?? []).filter((s) => s.key !== key);
      return [...rest, { key: res.key, value: res.value, updated_at: res.updated_at }].sort((a, b) =>
        a.key < b.key ? -1 : a.key > b.key ? 1 : 0,
      );
    });
    if (!res.live && useWorkspace.getState().container === "running") {
      toast.warning(`Saved ${key}, but the running repl didn't receive it`, {
        description: "Stop and start the repl to load it.",
      });
    }
  };

  const keyTrim = newKey.trim();
  const newKeyProblem = keyProblem(keyTrim);
  const exists = !!secrets?.some((s) => s.key === keyTrim);

  const add = async () => {
    if (!keyTrim || newKeyProblem || adding) return;
    setAdding(true);
    try {
      await save(keyTrim, newValue);
      toast.success(exists ? `Updated ${keyTrim}` : `Added ${keyTrim}`);
      setNewKey("");
      setNewValue("");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setAdding(false);
    }
  };

  const saveEdit = async () => {
    if (!editing || saving) return;
    setSaving(true);
    try {
      await save(editing.key, editing.value);
      toast.success(`Updated ${editing.key}`);
      setEditing(null);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const doDelete = async () => {
    const key = toDelete;
    setToDelete(null);
    if (!key) return;
    try {
      await replsApi.deleteSecret(repl.id, key);
      setSecrets((list) => (list ?? []).filter((s) => s.key !== key));
      toast.success(`Deleted ${key}`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const toggleReveal = (key: string) =>
    setRevealed((r) => {
      const next = new Set(r);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  let body: React.ReactNode;
  if (!editable) {
    body = <Hint>Only editors can see and change secrets.</Hint>;
  } else if (!secrets) {
    body = loadError ? (
      <p className="p-3 text-xs text-fault">{loadError}</p>
    ) : (
      <div className="flex items-center gap-2 p-3 text-xs text-muted-foreground">
        <Loader2 className="size-3 animate-spin" /> Loading secrets…
      </div>
    );
  } else {
    body = (
      <div className="space-y-4 p-3">
        <form
          className="space-y-1.5"
          aria-label="Add a secret"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Input
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            placeholder="NAME"
            aria-label="Secret name"
            aria-invalid={!!newKeyProblem}
            autoComplete="off"
            spellCheck={false}
            className="h-7 font-mono text-xs"
          />
          <Textarea
            value={newValue}
            onChange={(e) => setNewValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void add();
              }
            }}
            placeholder="value"
            aria-label="Secret value"
            autoComplete="off"
            spellCheck={false}
            rows={2}
            className="max-h-40 min-h-12 px-2 py-1.5 font-mono text-xs md:text-xs"
          />
          {newKeyProblem ? (
            <p className="text-[11px] text-fault">{newKeyProblem}</p>
          ) : exists ? (
            <p className="text-[11px] text-muted-foreground">
              <span className="font-mono text-foreground">{keyTrim}</span> exists; saving replaces its value.
            </p>
          ) : null}
          <Button type="submit" size="xs" className="w-full" disabled={!keyTrim || !!newKeyProblem || adding}>
            {adding ? <Loader2 className="animate-spin" /> : <Plus />}
            {exists ? "Update secret" : "Add secret"}
          </Button>
        </form>

        <section className="space-y-1.5" aria-label="Secrets">
          <div className="text-xs font-medium text-muted-foreground">
            Secrets <span className="tabular">{secrets.length}</span>
          </div>
          {secrets.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              None yet. Add API keys and other values your code reads from the environment.
            </p>
          ) : (
            <ul className="space-y-1">
              {secrets.map((s) => {
                const shown = revealed.has(s.key);
                const isEditing = editing?.key === s.key;
                return (
                  <li key={s.key} className="group rounded border border-transparent p-1.5 hover:border-border hover:bg-accent/50">
                    <div className="flex items-center gap-1">
                      <KeyRound className="size-3 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 font-mono text-xs font-medium break-all text-foreground">{s.key}</span>
                      <div className="ml-auto flex shrink-0 items-center">
                        <IconBtn label={shown ? `Hide ${s.key}` : `Show ${s.key}`} onClick={() => toggleReveal(s.key)}>
                          {shown ? <EyeOff /> : <Eye />}
                        </IconBtn>
                        <IconBtn
                          label={`Copy ${s.key}`}
                          onClick={() => {
                            void navigator.clipboard?.writeText(s.value);
                            toast.success(`Copied ${s.key}`);
                          }}
                        >
                          <Copy />
                        </IconBtn>
                        <IconBtn label={`Edit ${s.key}`} onClick={() => setEditing({ key: s.key, value: s.value })}>
                          <Pencil />
                        </IconBtn>
                        <IconBtn label={`Delete ${s.key}`} danger onClick={() => setToDelete(s.key)}>
                          <Trash2 />
                        </IconBtn>
                      </div>
                    </div>
                    {isEditing ? (
                      <div className="mt-1 space-y-1">
                        <Textarea
                          value={editing.value}
                          onChange={(e) => setEditing({ key: s.key, value: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                              e.preventDefault();
                              void saveEdit();
                            } else if (e.key === "Escape") setEditing(null);
                          }}
                          aria-label={`Value of ${s.key}`}
                          autoFocus
                          autoComplete="off"
                          spellCheck={false}
                          rows={2}
                          className="max-h-40 min-h-12 px-2 py-1.5 font-mono text-xs md:text-xs"
                        />
                        <div className="flex justify-end gap-1">
                          <Button size="xs" variant="ghost" onClick={() => setEditing(null)}>
                            <X /> Cancel
                          </Button>
                          <Button size="xs" onClick={() => void saveEdit()} disabled={saving}>
                            {saving ? <Loader2 className="animate-spin" /> : <Check />} Save
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div
                        className={cn(
                          "mt-0.5 pl-4 font-mono text-[11px] break-all whitespace-pre-wrap",
                          shown ? "text-foreground" : "text-muted-foreground select-none",
                        )}
                      >
                        {shown ? s.value || <span className="text-muted-foreground italic">(empty)</span> : MASK}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Secrets are environment variables for this repl. Changes apply on the next Run and in new shells; a
          shell that's already open keeps the old values. They aren't written to your files or history, viewers
          can't see them, and forks don't get them.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-8 shrink-0 items-center gap-1 px-2">
        <span className="mr-auto text-xs font-semibold text-foreground">Secrets</span>
        <Button variant="ghost" size="icon-xs" title="Refresh" disabled={!editable || loading} onClick={() => void load()}>
          <RefreshCw className={cn(loading && "animate-spin")} />
        </Button>
      </div>
      <ScrollArea className="min-h-0 flex-1">{body}</ScrollArea>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {toDelete}?</AlertDialogTitle>
            <AlertDialogDescription>
              The next Run and new shells won't have it. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-[#1c0a0b] hover:bg-destructive/90" onClick={() => void doDelete()}>
              Delete secret
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function IconBtn({
  label,
  danger,
  onClick,
  children,
}: {
  label: string;
  danger?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "flex size-5 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:text-foreground [&_svg]:size-3",
        danger && "hover:text-fault",
      )}
    >
      {children}
    </button>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="p-3 text-xs text-muted-foreground">{children}</p>;
}
