"""Text search across a repl's files, run on the host so it works whether or
not the container is up. Blocking; call via run_in_threadpool.

The repl user controls every byte under the root and can swap paths for
symlinks at any moment, so the walk never follows one: os.fwalk with
follow_symlinks=False never descends a symlinked directory, and each file is
opened relative to its parent's fd with O_NOFOLLOW (a symlinked file fails
with ELOOP and is skipped) and O_NONBLOCK (a FIFO can't hang us), then
checked to be a regular file.

Regex mode uses the `regex` module, whose matcher takes a timeout, so a
catastrophic pattern costs at most the remaining time budget. Plain mode
escapes the query, which can't backtrack.
"""
import os
import re
import stat
import time

import regex

# Same pruning as the file tree (fsops.SKIP_DESCEND), plus .git everywhere
# and .repl (installed packages) at the root.
SKIP_DIRS = {
    "node_modules", "__pycache__", "target", ".venv", "venv", "bin", "obj", ".gradle", "build",
    ".mypy_cache", ".pytest_cache", "dist", ".next",
}
MAX_MATCHES = 500
MAX_LINE_CHARS = 300
MAX_FILE_BYTES = 1024 * 1024
MAX_QUERY_CHARS = 200
TIME_BUDGET_S = 3.0
BINARY_SNIFF = 8192


class SearchError(ValueError):
    """Bad query (empty, too long, or an invalid regex)."""


def _u16(s: str) -> int:
    """Length in UTF-16 code units: what Monaco and JS count as columns."""
    return len(s.encode("utf-16-le")) // 2


def compile_query(q: str, use_regex: bool, case: bool):
    if not q:
        raise SearchError("Empty query")
    if len(q) > MAX_QUERY_CHARS:
        raise SearchError(f"Query longer than {MAX_QUERY_CHARS} characters")
    if not use_regex:
        return re.compile(re.escape(q), 0 if case else re.IGNORECASE)
    try:
        return regex.compile(q, regex.V0 | (0 if case else regex.IGNORECASE))
    except regex.error as e:
        raise SearchError(f"Invalid regex: {e}") from None


def _read_text(name: str, dir_fd: int) -> str | None:
    try:
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=dir_fd)
    except OSError:
        return None  # symlink (ELOOP), vanished, unreadable
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_size > MAX_FILE_BYTES:
            return None
        os.set_blocking(fd, True)
        with os.fdopen(fd, "rb", closefd=False) as f:
            data = f.read(MAX_FILE_BYTES + 1)
    except OSError:
        return None
    finally:
        os.close(fd)
    if len(data) > MAX_FILE_BYTES or b"\0" in data[:BINARY_SNIFF]:
        return None
    return data.decode("utf-8", errors="replace")


def _hit(path: str, lineno: int, line: str, start: int, end: int) -> dict:
    # Keep the match in view: a window of MAX_LINE_CHARS starting a little
    # before it, without the line's leading indentation.
    a = 0
    if len(line) > MAX_LINE_CHARS:
        a = min(max(0, start - 60), len(line) - MAX_LINE_CHARS)
    while a < start and line[a] in " \t":
        a += 1
    text = line[a:a + MAX_LINE_CHARS]
    return {
        "path": path,
        "line": lineno,
        "col": _u16(line[:start]) + 1,
        "text": text,
        "match_start": _u16(line[a:start]),
        "match_len": _u16(line[start:min(end, a + MAX_LINE_CHARS)]),
    }


def search_dir(root: str, q: str, use_regex: bool = False, case: bool = False,
               max_matches: int = MAX_MATCHES, time_budget: float = TIME_BUDGET_S) -> tuple[list[dict], str | None]:
    """Search every text file under `root`. Returns (matches, truncated) where
    truncated is None, "limit" (hit max_matches) or "time" (out of budget)."""
    pattern = compile_query(q, use_regex, case)
    deadline = time.monotonic() + time_budget
    out: list[dict] = []
    root = str(root)
    try:
        walker = os.fwalk(root, follow_symlinks=False)
        try:
            for dirpath, dirnames, filenames, dirfd in walker:
                at_root = dirpath == root
                dirnames[:] = sorted(
                    d for d in dirnames if d != ".git" and d not in SKIP_DIRS and not (at_root and d == ".repl")
                )
                rel_dir = "" if at_root else os.path.relpath(dirpath, root).replace(os.sep, "/")
                for name in sorted(filenames):
                    if time.monotonic() > deadline:
                        return out, "time"
                    text = _read_text(name, dirfd)
                    if text is None:
                        continue
                    path = f"{rel_dir}/{name}" if rel_dir else name
                    for lineno, line in enumerate(text.split("\n"), 1):
                        if line.endswith("\r"):
                            line = line[:-1]
                        if use_regex:
                            remaining = deadline - time.monotonic()
                            if remaining <= 0:
                                return out, "time"
                            matches = pattern.finditer(line, timeout=remaining)
                        else:
                            matches = pattern.finditer(line)
                        try:
                            for m in matches:
                                if m.end() == m.start():
                                    continue  # empty match (e.g. `x*`): nothing to show
                                out.append(_hit(path, lineno, line, m.start(), m.end()))
                                if len(out) >= max_matches:
                                    return out, "limit"
                        except TimeoutError:
                            return out, "time"
        finally:
            walker.close()  # release the directory fds fwalk holds open
    except FileNotFoundError:
        pass
    return out, None
