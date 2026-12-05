import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { ReplTable } from "@/components/ReplCard";
import { errorMessage } from "@/lib/api";
import { replsApi } from "@/lib/repls";
import type { Repl } from "@/lib/types";
import { useAuthStore } from "@/stores/auth";

export function ExplorePage() {
  const [repls, setRepls] = useState<Repl[] | null>(null);
  const [q, setQ] = useState("");
  const [forkingId, setForkingId] = useState<string | null>(null);
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    replsApi
      .explore()
      .then(setRepls)
      .catch((e) => {
        toast.error(`Couldn't load public repls: ${errorMessage(e)}`);
        setRepls([]);
      });
  }, []);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (repls ?? []).filter(
      (r) =>
        !s ||
        r.name.toLowerCase().includes(s) ||
        r.language.toLowerCase().includes(s) ||
        r.owner.username.toLowerCase().includes(s),
    );
  }, [repls, q]);

  /** Fork into the user's account and open the copy; `run` has the workspace press Run once it's up. */
  const fork = async (repl: Repl, run = false) => {
    if (!user) {
      // Log in, come back here, then finish the fork. The pending action rides
      // in router state, not the URL, so a link can't fork into someone's account.
      navigate("/login", { state: { from: { pathname: "/explore" }, then: { fork: repl.id, run } } });
      return;
    }
    if (forkingId) return;
    setForkingId(repl.id);
    try {
      const forked = await replsApi.fork(repl.id);
      toast.success(`Forked ${repl.name}`);
      navigate(run ? `/repl/${forked.id}?run=1` : `/repl/${forked.id}`);
    } catch (e) {
      toast.error(`Fork failed: ${errorMessage(e)}`);
      setForkingId(null);
    }
  };

  // Back from logging in with a fork pending: do it once, then drop it from history.
  const pending = (location.state as { fork?: string; run?: boolean } | null) ?? null;
  const resumed = useRef(false);
  useEffect(() => {
    if (!pending?.fork || !user || !repls || resumed.current) return;
    resumed.current = true;
    navigate(location.pathname, { replace: true, state: null });
    const repl = repls.find((r) => r.id === pending.fork);
    if (repl) void fork(repl, !!pending.run);
    else toast.error("That repl isn't public anymore.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, user, repls]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-semibold tracking-tight">Explore</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Public repls from everyone on this server. Open one to read it, or fork & run your own copy.
          </p>
        </div>
        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Filter by name, language or owner"
            aria-label="Filter public repls"
            className="pl-8"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>
      {!repls ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading public repls…
        </div>
      ) : repls.length === 0 ? (
        <p className="text-sm text-muted-foreground">No public repls yet. Make one of yours public from its Share dialog.</p>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground">No public repls match “{q}”.</p>
      ) : (
        <ReplTable
          repls={filtered}
          showOwner
          showRole={false}
          onFork={(r) => void fork(r)}
          onForkRun={(r) => void fork(r, true)}
          forkingId={forkingId}
          label="Public repls"
        />
      )}
    </div>
  );
}
