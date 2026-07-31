# src/utils/llm_provider.py
"""LLM model initialization with custom OpenAI-compatible provider support."""

import os
import logging
from typing import Any, Optional

from langchain_anthropic import ChatAnthropic
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_ollama import ChatOllama
from langchain_openai import ChatOpenAI
from langchain_aws import ChatBedrock

from app.config import settings

logger = logging.getLogger(__name__)


# 占位工具：部分 litellm 代理（kimi-k2.7 等）在强制 extended thinking 时，
# 会在请求里注入 tool_choice，但 browser-use 以 raw 模式调用时不带 tools，
# 触发 "Anthropic doesn't support tool calling without 'tools=' param specified"。
# 附加一个占位 tools 并把 tool_choice 设为 none，即可通过该代理的校验，
# 同时强制模型以纯文本返回 JSON（raw 模式由 browser-use 解析）。
_DUMMY_TOOL = {
    "type": "function",
    "function": {
        "name": "noop_placeholder",
        "description": "Placeholder tool required by the proxy; the model must never call it.",
        "parameters": {"type": "object", "properties": {}},
    },
}


class ThinkingSafeChatOpenAI(ChatOpenAI):
    """ChatOpenAI 的包装：为每个请求附加占位 tools 并将 tool_choice 设为 none。

    仅当调用方未自带 tools 时注入（with_structured_output 等结构化输出路径自带
    tools/tool_choice，不应被覆盖）。用于兼容强制 thinking 的 litellm 代理。
    """

    @property
    def thinking_workaround(self) -> bool:
        return bool(getattr(self, "_thinking_workaround", True))

    def _maybe_inject(self, kwargs: dict) -> None:
        if not self.thinking_workaround:
            return
        # 结构化输出路径已自带 tools；不要覆盖它（否则会破坏 validator/planner）。
        if "tools" not in kwargs:
            kwargs["tools"] = [_DUMMY_TOOL]
            kwargs["tool_choice"] = {"type": "none"}

    def _create_chat_result(self, response, generation_info=None):
        # 代理强制 thinking 时，模型在收到 tools 后会以 tool_call 形式返回动作
        # （content 为空），而 browser-use 的 raw 模式需要从 content 里解析 JSON。
        # 这里把 tool_call 的参数回填到 content，兼容 raw 解析。
        if not isinstance(response, dict):
            try:
                msg = response.choices[0].message
                content = getattr(msg, "content", None)
                tool_calls = getattr(msg, "tool_calls", None)
                if (not content) and tool_calls:
                    tc = tool_calls[0]
                    fn = getattr(tc, "function", None)
                    args = getattr(fn, "arguments", None) if fn is not None else None
                    if args:
                        msg.content = args
            except Exception:
                pass
        return super()._create_chat_result(response, generation_info)

    def _generate(self, messages, stop=None, run_manager=None, **kwargs):
        self._maybe_inject(kwargs)
        return super()._generate(messages, stop=stop, run_manager=run_manager, **kwargs)

    async def _agenerate(self, messages, stop=None, run_manager=None, **kwargs):
        self._maybe_inject(kwargs)
        return await super()._agenerate(messages, stop=stop, run_manager=run_manager, **kwargs)


def _create_anthropic(kwargs: dict) -> ChatAnthropic:
    api_key = kwargs.get("api_key") or settings.anthropic_api_key or ""
    return ChatAnthropic(
        model=kwargs.get("model_name", "claude-3-5-sonnet-20241022"),
        temperature=kwargs.get("temperature", 0.0),
        base_url=kwargs.get("base_url") or "https://api.anthropic.com",
        api_key=api_key,
    )


def _create_google(kwargs: dict) -> ChatGoogleGenerativeAI:
    api_key = kwargs.get("api_key") or settings.google_api_key or ""
    return ChatGoogleGenerativeAI(
        model=kwargs.get("model_name", "gemini-2.0-flash-exp"),
        temperature=kwargs.get("temperature", 0.0),
        api_key=api_key,
    )


def _create_ollama(kwargs: dict) -> ChatOllama:
    return ChatOllama(
        model=kwargs.get("model_name", "qwen2.5:7b"),
        temperature=kwargs.get("temperature", 0.0),
        num_ctx=kwargs.get("num_ctx", 32000),
        base_url=kwargs.get("base_url") or settings.ollama_endpoint,
    )


def _create_bedrock(kwargs: dict) -> ChatBedrock:
    return ChatBedrock(
        model=kwargs.get("model_name", "anthropic.claude-3-sonnet-20240229-v1:0"),
        temperature=kwargs.get("temperature", 0.0),
        region_name=kwargs.get("region", settings.aws_region),
    )


_SPECIAL_PROVIDERS = {
    "anthropic": _create_anthropic,
    "google": _create_google,
    "ollama": _create_ollama,
    "bedrock": _create_bedrock,
}


def get_llm_model(provider: str, **kwargs) -> Any:
    """
    Initialize LLM model.

    For special providers (anthropic, google, ollama, bedrock), uses dedicated SDK.
    For all other providers, uses OpenAI-compatible ChatOpenAI with configurable base_url.

    API key priority:
        1. kwargs.get("api_key") — passed from request body
        2. settings.<provider>_api_key — from .env / environment
        3. os.getenv("<PROVIDER>_API_KEY") — fallback for dynamic providers

    Args:
        provider: Provider name (e.g. "openai", "custom", "anthropic")
        **kwargs:
            model_name: Model name
            temperature: Temperature (0.0-2.0)
            base_url: API base URL (for OpenAI-compatible providers)
            api_key: API key
            num_ctx: Context length (for ollama)
    """
    if provider in _SPECIAL_PROVIDERS:
        return _SPECIAL_PROVIDERS[provider](kwargs)

    # OpenAI-compatible providers
    api_key = (
        kwargs.get("api_key")
        or getattr(settings, f"{provider}_api_key", None)
        or os.getenv(f"{provider.upper()}_API_KEY", "")
    )
    base_url = (
        kwargs.get("base_url")
        or getattr(settings, f"{provider}_base_url", None)
        or os.getenv(f"{provider.upper()}_BASE_URL", "")
        or getattr(settings, f"{provider}_endpoint", None)
        or os.getenv(f"{provider.upper()}_ENDPOINT", "")
    )

    # 兼容强制 thinking 的 litellm 代理：给每个请求附加占位 tools + tool_choice none。
    max_tokens = getattr(settings, "llm_max_tokens", None) or kwargs.get("max_tokens")
    if settings.llm_proxy_thinking_workaround:
        return ThinkingSafeChatOpenAI(
            model=kwargs.get("model_name", "gpt-4o"),
            temperature=kwargs.get("temperature", 0.0),
            base_url=base_url or None,
            api_key=api_key or None,
            max_tokens=max_tokens,
        )
    return ChatOpenAI(
        model=kwargs.get("model_name", "gpt-4o"),
        temperature=kwargs.get("temperature", 0.0),
        base_url=base_url or None,
        api_key=api_key or None,
        max_tokens=max_tokens,
    )
