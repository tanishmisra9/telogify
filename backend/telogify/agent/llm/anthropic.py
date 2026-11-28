"""Anthropic LLM provider (prompt caching: a system-block breakpoint plus top-level automatic
caching that follows the conversation history)."""

from langchain_core.messages import SystemMessage

from telogify.agent.llm.registry import LLMProvider, register
from telogify.config import Settings


@register("anthropic")
def create(settings: Settings) -> LLMProvider:
    if not settings.anthropic_api_key:
        raise RuntimeError(
            "ANTHROPIC_API_KEY is not set. The insight agent needs it; refusing to run "
            "rather than fabricate numbers."
        )

    def build_model():
        from langchain_anthropic import ChatAnthropic

        return ChatAnthropic(
            model=settings.anthropic_model,
            api_key=settings.anthropic_api_key,
            max_tokens=4096,
            # Top-level automatic caching: the breakpoint moves to the last block of each
            # request, so every ReAct step reads the previous step's history from cache.
            model_kwargs={"cache_control": {"type": "ephemeral"}},
        )

    def build_system_message(prompt: str) -> SystemMessage:
        # Breakpoint 1 of 2: order in the request is tools -> system -> messages, so this one
        # caches tool schemas + system prompt together. Breakpoint 2 is the top-level automatic
        # cache_control on the model (build_model), which moves with the ReAct history.
        return SystemMessage(
            content=[{"type": "text", "text": prompt, "cache_control": {"type": "ephemeral"}}]
        )

    return LLMProvider(
        name="anthropic", build_model=build_model, build_system_message=build_system_message
    )
