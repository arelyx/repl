"""Per-repl secrets: validation, storage helpers and delivery to the agent.

The backend pushes the repl's whole secret set to its agent (`PUT /secrets`)
after every start and after every change while the container runs. The agent
keeps it in memory and adds it to the environment of each process it spawns
(Run, new shells, language servers, the packager), so an edit applies to the
next Run without a restart and nothing is written to the repl's files.
"""
import asyncio
import logging
import re

import httpx
from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ReplSecret
from app.services import runtime

log = logging.getLogger("repl.secrets")

KEY_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,127}$")
MAX_SECRETS = 100
MAX_VALUE_BYTES = 64 * 1024
# All names and values together. Every process the agent starts carries them
# in its environment, and execve fails (E2BIG) once argv + env pass ~2 MB.
MAX_TOTAL_BYTES = 512 * 1024

# One push at a time per repl, each reading the set after the previous one,
# so two quick edits can't land at the agent in the wrong order.
_push_locks: dict[str, asyncio.Lock] = {}


def check_key(key: str) -> None:
    if not KEY_RE.match(key):
        raise HTTPException(
            status_code=400,
            detail="Secret names use letters, digits and _, don't start with a digit, and are at most 128 characters",
        )


def check_value(value: str) -> None:
    if "\0" in value:
        raise HTTPException(status_code=400, detail="Secret values can't contain NUL characters")
    if len(value.encode("utf-8")) > MAX_VALUE_BYTES:
        raise HTTPException(status_code=413, detail=f"Secret values are limited to {MAX_VALUE_BYTES // 1024} KB")


async def count(db: AsyncSession, repl_id: str) -> int:
    return await db.scalar(select(func.count()).select_from(ReplSecret).where(ReplSecret.repl_id == repl_id))


async def check_total(db: AsyncSession, repl_id: str, key: str, value: str) -> None:
    """Refuse a change that would take the whole set past MAX_TOTAL_BYTES."""
    total = len(key) + len(value.encode("utf-8")) + 2
    for s in await list_secrets(db, repl_id):
        if s.key != key:
            total += len(s.key) + len(s.value.encode("utf-8")) + 2
    if total > MAX_TOTAL_BYTES:
        raise HTTPException(
            status_code=413, detail=f"A repl's secrets are limited to {MAX_TOTAL_BYTES // 1024} KB in total")


async def list_secrets(db: AsyncSession, repl_id: str) -> list[ReplSecret]:
    res = await db.execute(select(ReplSecret).where(ReplSecret.repl_id == repl_id).order_by(ReplSecret.key))
    return list(res.scalars().all())


def secret_out(s: ReplSecret) -> dict:
    return {"key": s.key, "value": s.value, "updated_at": s.updated_at}


async def push(db: AsyncSession, repl_id: str, *, check_running: bool = True) -> bool:
    """Send the repl's current secrets to its agent. Returns False when the
    container isn't running (the next start pushes) or the agent can't be
    reached."""
    lock = _push_locks.setdefault(repl_id, asyncio.Lock())
    async with lock:
        if check_running and await runtime.status(repl_id) != "running":
            return False
        env = {s.key: s.value for s in await list_secrets(db, repl_id)}
        for attempt in range(3):
            try:
                async with httpx.AsyncClient(timeout=5, headers=runtime.agent_headers(repl_id)) as client:
                    r = await client.put(runtime.agent_url(repl_id, "/secrets"), json={"env": env})
                if r.status_code == 200:
                    return True
                log.warning("secrets push to %s: agent answered %s", repl_id, r.status_code)
                return False
            except httpx.HTTPError as e:
                if attempt == 2:
                    log.warning("secrets push to %s failed: %s", repl_id, e)
                    return False
                await asyncio.sleep(0.3)
    return False
