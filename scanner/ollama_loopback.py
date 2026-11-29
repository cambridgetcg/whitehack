"""Fail-closed loopback endpoint verification for local Qwythos / Ollama scanners.

Enforces docs/WHITEHACK.md's local-model boundary:
  An OLLAMA_HOST-compatible client can point off-device, so "local model" is a
  configuration to verify before invoking `ollama`, never an unverified assumption.
"""

from __future__ import annotations

import ipaddress
import os
from urllib.parse import urlsplit

DEFAULT_LOCAL_OLLAMA_HOST = "http://127.0.0.1:11434"

STRIPPED_ENV_KEYS = frozenset(
    {
        "AT_API_KEY",
        "AGENTTOOL_API_KEY",
        "ANTHROPIC_API_KEY",
        "OPENAI_API_KEY",
        "GEMINI_API_KEY",
        "GITHUB_TOKEN",
        "GH_TOKEN",
        "CLOUDFLARE_API_TOKEN",
        "CLOUDFLARE_API_KEY",
        "AWS_ACCESS_KEY_ID",
        "AWS_SECRET_ACCESS_KEY",
        "AWS_SESSION_TOKEN",
        "SSH_AUTH_SOCK",
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "ALL_PROXY",
        "NO_PROXY",
        "http_proxy",
        "https_proxy",
        "all_proxy",
        "no_proxy",
    }
)


class LoopbackEndpointError(ValueError):
    """Raised when OLLAMA_HOST is malformed or points off-device."""


def verify_loopback_ollama_host(raw_host: str | None = None) -> str:
    """Validate that an OLLAMA_HOST value targets strictly local loopback.

    Accepts empty/unset (returns http://127.0.0.1:11434), or explicit loopback
    origins (localhost, 127.0.0.0/8, ::1) with optional port and no userinfo,
    path, query, or fragment. Rejects 0.0.0.0, ::, LAN/WAN IPs, IPv4-mapped
    non-loopback IPv6 addresses, and remote hostnames fail-closed.
    """
    value = (raw_host if raw_host is not None else os.environ.get("OLLAMA_HOST", "")).strip()
    if not value:
        return DEFAULT_LOCAL_OLLAMA_HOST

    candidate = value if "://" in value else f"http://{value}"
    parsed = urlsplit(candidate)

    if parsed.scheme not in ("http", "https"):
        raise LoopbackEndpointError(
            f"Refusing OLLAMA_HOST with unsupported scheme {parsed.scheme!r}; only http/https loopback is allowed"
        )
    if parsed.username is not None or parsed.password is not None:
        raise LoopbackEndpointError("Refusing OLLAMA_HOST containing userinfo credentials")
    if parsed.path not in ("", "/") or parsed.query or parsed.fragment:
        raise LoopbackEndpointError("Refusing OLLAMA_HOST with path, query, or fragment components")

    hostname = (parsed.hostname or "").strip().lower()
    if not hostname:
        raise LoopbackEndpointError("Refusing OLLAMA_HOST with missing hostname")

    try:
        port = parsed.port if parsed.port is not None else 11434
    except ValueError as exc:
        raise LoopbackEndpointError(f"Refusing OLLAMA_HOST with invalid port: {exc}") from exc
    if port < 1 or port > 65535:
        raise LoopbackEndpointError(f"Refusing OLLAMA_HOST with out-of-range port {port}")

    if hostname == "localhost":
        return f"{parsed.scheme}://localhost:{port}"

    try:
        ip = ipaddress.ip_address(hostname)
    except ValueError as exc:
        raise LoopbackEndpointError(
            f"Refusing non-loopback OLLAMA_HOST hostname {hostname!r} (must be localhost, 127.0.0.1, or ::1)"
        ) from exc

    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped

    if not ip.is_loopback:
        raise LoopbackEndpointError(
            f"Refusing non-loopback OLLAMA_HOST address {str(ip)!r} (prevents off-device source exfiltration)"
        )

    host_fmt = f"[{ip}]" if isinstance(ip, ipaddress.IPv6Address) else str(ip)
    return f"{parsed.scheme}://{host_fmt}:{port}"


def build_local_ollama_env(base_env: dict[str, str] | None = None) -> dict[str, str]:
    """Return a stripped child environment pinned to a verified loopback OLLAMA_HOST."""
    src = dict(os.environ if base_env is None else base_env)
    verified_host = verify_loopback_ollama_host(src.get("OLLAMA_HOST"))
    for key in STRIPPED_ENV_KEYS:
        src.pop(key, None)
    src["OLLAMA_HOST"] = verified_host
    src["NO_PROXY"] = "127.0.0.1,localhost,::1"
    return src
