from urllib.parse import urlparse

from langchain_core.messages import AIMessage, AnyMessage
from pydantic import BaseModel

from outing_agent import config

WEB_SEARCH_TOOL_TYPE = "web_search_20260318"
WEB_SEARCH_TOOL_NAME = "web_search"
WEB_SEARCH_PROVIDERS = frozenset({"anthropic"})


class Source(BaseModel):
    url: str
    title: str


class WebSearch(BaseModel):
    id: str
    message_index: int
    query: str
    result_urls: list[str] | None = None


def web_search_max_uses(provider: str) -> int | None:
    if config.WEB_SEARCH_ENABLED and provider in WEB_SEARCH_PROVIDERS:
        return config.WEB_SEARCH_MAX_USES
    return None


def web_search_tool(max_uses: int) -> dict:
    return {
        "type": WEB_SEARCH_TOOL_TYPE,
        "name": WEB_SEARCH_TOOL_NAME,
        "max_uses": max_uses,
        # Direct calls keep results as plain blocks the run can ground sources against.
        "allowed_callers": ["direct"],
    }


def _blocks(message: AnyMessage) -> list[dict]:
    if not isinstance(message, AIMessage) or not isinstance(message.content, list):
        return []
    return [block for block in message.content if isinstance(block, dict)]


def _result_rows(block: dict) -> list[dict] | None:
    content = block.get("content")
    if not isinstance(content, list):
        return None
    return [row for row in content if isinstance(row, dict) and isinstance(row.get("url"), str)]


def web_searches(messages: list[AnyMessage]) -> list[WebSearch]:
    results: dict[str, list[str] | None] = {}
    for message in messages:
        for block in _blocks(message):
            if block.get("type") == "web_search_tool_result":
                rows = _result_rows(block)
                results[block.get("tool_use_id")] = (
                    None if rows is None else [row["url"] for row in rows]
                )
    return [
        WebSearch(
            id=block["id"],
            message_index=index,
            query=str((block.get("input") or {}).get("query", "")),
            result_urls=results.get(block["id"]),
        )
        for index, message in enumerate(messages)
        for block in _blocks(message)
        if block.get("type") == "server_tool_use" and block.get("name") == WEB_SEARCH_TOOL_NAME
    ]


def found_sources(messages: list[AnyMessage]) -> dict[str, Source]:
    sources: dict[str, Source] = {}
    for message in messages:
        for block in _blocks(message):
            if block.get("type") == "web_search_tool_result":
                rows = _result_rows(block) or []
            elif block.get("type") == "text":
                rows = [
                    citation
                    for citation in block.get("citations") or []
                    if isinstance(citation, dict)
                    and citation.get("type") == "web_search_result_location"
                    and isinstance(citation.get("url"), str)
                ]
            else:
                continue
            for row in rows:
                sources.setdefault(
                    row["url"], Source(url=row["url"], title=str(row.get("title") or row["url"]))
                )
    return sources


def source_label(url: str) -> str:
    host = urlparse(url).hostname or url
    return host.removeprefix("www.")
