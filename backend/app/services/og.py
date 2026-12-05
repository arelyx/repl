"""Link-preview (Open Graph / Twitter card) tags for the SPA's <head>.

nginx pulls these into index.html with an SSI include (nginx/nginx.conf,
`/_og`), so crawlers, which don't run JavaScript, see a public repl's name,
description and owner. Anything that isn't a public repl (private, missing,
malformed id, any other page) gets the site-wide tags, byte for byte the
same, so the response says nothing about whether a private repl exists.

Stdlib only, so it can be tested without the app's dependencies.
"""
import re
from dataclasses import dataclass
from html import escape

SITE_NAME = "Repl"
SITE_TITLE = "Repl"
SITE_DESCRIPTION = "Repl: code, run, and collaborate in the browser in dozens of languages."
IMAGE_PATH = "/og-image.png"
IMAGE_ALT = "Repl: code, run, and collaborate in the browser"

_MAX_TITLE = 120
_MAX_DESCRIPTION = 300
# Whitespace and C0/C1 controls collapse to one space; previews are one line.
_CONTROL = re.compile(r"[\x00-\x20\x7f-\x9f  ]+")


@dataclass(frozen=True)
class ReplPreview:
    id: str
    name: str
    description: str
    owner: str
    language: str


def _clean(text: str | None, limit: int) -> str:
    text = _CONTROL.sub(" ", text or "").strip()
    if len(text) > limit:
        text = text[: limit - 1].rstrip() + "…"
    return text


def _e(s: str) -> str:
    return escape(s, quote=True)


def _tags(title: str, description: str, url: str, image: str, og_type: str) -> str:
    lines = [
        f"<title>{_e(title)}</title>",
        f'<meta name="description" content="{_e(description)}" />',
        f'<meta property="og:site_name" content="{_e(SITE_NAME)}" />',
        f'<meta property="og:type" content="{_e(og_type)}" />',
        f'<meta property="og:title" content="{_e(title)}" />',
        f'<meta property="og:description" content="{_e(description)}" />',
        f'<meta property="og:url" content="{_e(url)}" />',
        f'<meta property="og:image" content="{_e(image)}" />',
        '<meta property="og:image:width" content="1200" />',
        '<meta property="og:image:height" content="630" />',
        f'<meta property="og:image:alt" content="{_e(IMAGE_ALT)}" />',
        '<meta name="twitter:card" content="summary_large_image" />',
        f'<meta name="twitter:title" content="{_e(title)}" />',
        f'<meta name="twitter:description" content="{_e(description)}" />',
        f'<meta name="twitter:image" content="{_e(image)}" />',
    ]
    return "\n    ".join(lines) + "\n"


def render_meta(base_url: str, repl: ReplPreview | None = None) -> str:
    """Head tags for a public repl, or the site-wide ones when `repl` is None.

    `base_url` is the public origin (scheme://host[:port]); every URL in the
    output is absolute, as crawlers require. The caller must pass a repl only
    when it is public.
    """
    base = base_url.rstrip("/")
    image = base + IMAGE_PATH
    if repl is None:
        return _tags(SITE_TITLE, SITE_DESCRIPTION, base + "/", image, "website")
    owner = _clean(repl.owner, 64)
    name = _clean(repl.name, _MAX_TITLE) or "Untitled repl"
    kind = _clean(repl.language, 40)
    desc = _clean(repl.description, _MAX_DESCRIPTION)
    if desc:
        description = f"{desc} (by @{owner})"
    elif kind:
        description = f"A {kind} repl by @{owner} on Repl."
    else:
        description = f"A repl by @{owner} on Repl."
    return _tags(f"{name} by @{owner} - Repl", description, f"{base}/repl/{repl.id}", image, "article")
