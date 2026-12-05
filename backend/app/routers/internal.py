import hmac
import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from app.config import settings
from app.database import get_db
from app.models import PreviewCert, Repl, User
from app.schemas import InternalFileWrite
from app.security import get_optional_user
from app.services import fsops, og, runtime
from app.services.repls import ROLE_RANK, get_role

router = APIRouter(prefix="/internal", tags=["internal"])

# lsp needs editor: language servers run project code (build scripts,
# Maven/Gradle imports), so they are as powerful as a shell.
# pkg installs packages, which runs their install scripts: also shell-level.
SERVICE_MIN_ROLE = {"run": "viewer", "shell": "editor", "vnc": "editor", "lsp": "editor", "pkg": "editor"}


@router.get("/auth-repl")
async def auth_repl(
    x_repl_id: str = Header(""),
    x_repl_service: str = Header(""),
    user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    min_role = SERVICE_MIN_ROLE.get(x_repl_service)
    if min_role is None or not x_repl_id:
        return Response(status_code=403)
    repl = await db.get(Repl, x_repl_id)
    if repl is None:
        return Response(status_code=403 if user else 401)
    role = await get_role(db, repl, user)
    if role is None or ROLE_RANK[role] < ROLE_RANK[min_role]:
        return Response(status_code=401 if user is None else 403)
    if ROLE_RANK[role] >= ROLE_RANK["editor"]:
        runtime.touch_editor(repl.id)
    # nginx forwards both to the agent: the role (viewers can't control Run)
    # and the repl's agent token, which the agent requires on every request.
    return Response(status_code=204, headers={
        "X-Repl-Role": role, "X-Agent-Token": runtime.agent_token(repl.id)})


@router.get("/collab-auth")
async def collab_auth(
    repl_id: str = Query(...),
    path: str = Query(""),
    user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    if user is None:
        raise HTTPException(status_code=401, detail="Not authenticated")
    repl = await db.get(Repl, repl_id)
    role = await get_role(db, repl, user) if repl else None
    if role is None:
        raise HTTPException(status_code=403, detail="Forbidden")
    if path:
        fsops.safe_path(repl_id, path)
    if ROLE_RANK[role] >= ROLE_RANK["editor"]:
        runtime.touch_editor(repl_id)
    return {
        "user_id": user.id,
        "username": user.username,
        "display_name": user.display_name,
        "read_only": ROLE_RANK[role] < ROLE_RANK["editor"],
    }


def _check_secret(secret: str) -> None:
    if not hmac.compare_digest(secret or "", settings.INTERNAL_SECRET):
        raise HTTPException(status_code=403, detail="Forbidden")


@router.get("/files/content")
async def internal_get(
    repl_id: str = Query(...),
    path: str = Query(...),
    x_internal_secret: str = Header(""),
    db: AsyncSession = Depends(get_db),
):
    _check_secret(x_internal_secret)
    if await db.get(Repl, repl_id) is None:
        raise HTTPException(status_code=404, detail="Repl not found")
    return {"content": await run_in_threadpool(fsops.read_text, repl_id, path)}


@router.put("/files/content")
async def internal_put(
    body: InternalFileWrite,
    x_internal_secret: str = Header(""),
    db: AsyncSession = Depends(get_db),
):
    _check_secret(x_internal_secret)
    if await db.get(Repl, body.repl_id) is None:
        raise HTTPException(status_code=404, detail="Repl not found")
    size = await run_in_threadpool(fsops.write_file, body.repl_id, body.path, body.content.encode("utf-8"))
    return {"path": body.path, "size": size}


_PREVIEW_PORT_DENY = {8008, 6080, 5900}


@router.get("/tls-ask")
async def tls_ask(domain: str = Query(""), db: AsyncSession = Depends(get_db)):
    """Caddy's on-demand TLS `ask` hook (deploy/Caddyfile.example): 200 only
    for `{id}-{port}.preview.<PREVIEW_HOST>` of a repl that exists and a port
    nginx would proxy, so nobody can make the host request certificates for
    arbitrary names. nginx serves this at /tls-ask to host-local callers only.

    Each new hostname is one certificate from the CA, and Let's Encrypt allows
    50 new certificates per registered domain per week, shared with every
    other site on that domain. New hostnames beyond PREVIEW_CERTS_PER_WEEK are
    refused (that preview fails TLS until the window moves on); hostnames
    already approved stay approved, so renewals are never blocked.
    """
    suffix = ".preview." + (settings.PREVIEW_HOST.strip() or settings.PUBLIC_HOST).split(":")[0].lower()
    domain = domain.strip().lower()
    if not domain.endswith(suffix):
        return Response(status_code=404)
    label = domain[: -len(suffix)]
    rid, _, port = label.rpartition("-")
    if not rid.isalnum() or not port.isdigit() or port.startswith("0"):
        return Response(status_code=404)
    if not 1 <= int(port) <= 65535 or int(port) in _PREVIEW_PORT_DENY:
        return Response(status_code=404)
    if await db.get(Repl, rid) is None:
        return Response(status_code=404)
    if await db.get(PreviewCert, domain) is not None:
        return Response(status_code=200)
    if settings.PREVIEW_CERTS_PER_WEEK >= 0:
        since = datetime.now(timezone.utc) - timedelta(days=7)
        recent = await db.scalar(
            select(func.count()).select_from(PreviewCert).where(PreviewCert.created_at > since))
        if recent >= settings.PREVIEW_CERTS_PER_WEEK:
            return Response(status_code=429)
    db.add(PreviewCert(domain=domain))
    try:
        await db.commit()
    except IntegrityError:  # a concurrent ask for the same hostname won
        await db.rollback()
    return Response(status_code=200)


_OG_REPL_ID = re.compile(r"[a-z0-9]{1,12}")


@router.get("/og")
async def og_meta(repl: str = Query(""), db: AsyncSession = Depends(get_db)):
    """Link-preview tags that nginx splices into index.html (SSI, `/_og`).

    A public repl gets its own name, description and owner. Everything else
    (no id, a private or missing repl) gets the site-wide tags, identical
    either way, so the answer never reveals that a private repl exists.
    Cookies are ignored: crawlers have none, and a preview must not depend on
    who asked.
    """
    preview = None
    if _OG_REPL_ID.fullmatch(repl):
        row = await db.get(Repl, repl)
        if row is not None and row.is_public:
            preview = og.ReplPreview(
                id=row.id, name=row.name, description=row.description or "",
                owner=row.owner.username, language=row.language or row.template)
    return Response(
        content=og.render_meta(settings.public_base_url, preview),
        media_type="text/html",
        headers={"Cache-Control": "no-store"},
    )
