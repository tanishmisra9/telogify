"""Drop-in LLM providers. Add a module under this package with @register(name) to extend."""

import importlib
import pkgutil

from telogify.agent.llm.registry import LLMProvider, create_provider, registered_names
from telogify.config import settings


def _discover_providers() -> None:
    """Import every module in this package so @register decorators run."""
    package = importlib.import_module(__name__)
    for _importer, name, _ispkg in pkgutil.iter_modules(package.__path__):
        if name.startswith("_") or name == "registry":
            continue
        importlib.import_module(f"{__name__}.{name}")


_discover_providers()


def resolve_provider(provider_name: str | None = None) -> LLMProvider:
    """Return the configured LLM provider from settings (LLM_PROVIDER in .env)."""
    name = (provider_name or settings.llm_provider).strip().lower()
    return create_provider(name, settings)


def cache_usage_line(messages) -> str:
    """One-line prompt-cache summary over a run's AI messages. LangChain normalizes both
    providers into usage_metadata.input_token_details.{cache_read,cache_creation}."""
    total = read = calls = 0
    created = None  # OpenAI never reports cache writes; only print the figure when someone does
    for m in messages:
        usage = getattr(m, "usage_metadata", None)
        if not usage:
            continue
        details = usage.get("input_token_details") or {}
        calls += 1
        total += usage.get("input_tokens", 0)
        read += details.get("cache_read", 0) or 0
        if details.get("cache_creation") is not None:
            created = (created or 0) + details["cache_creation"]
    pct = 100 * read / total if total else 0
    line = f"prompt cache: {calls} calls, {total} input tokens, {read} read from cache ({pct:.0f}%)"
    return line if created is None else f"{line}, {created} written"


__all__ = ["LLMProvider", "cache_usage_line", "registered_names", "resolve_provider"]
