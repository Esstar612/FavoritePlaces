import json

import httpx2
import pytest
from langchain_core.messages import AIMessage, HumanMessage

from evals import run_evals, scorers
from outing_agent import config
from outing_agent.graph.builder import (
    LIVE_FINALIZE_NOTE,
    WEB_SEARCH_NOTE,
    _answered_messages,
    build_graph,
    route_after_agent,
)
from outing_agent.places.fixtures import DEMO_UID
from outing_agent.places.store import FixturePlacesStore
from outing_agent.providers.factory import get_chat_model
from outing_agent.run import run_recommendation
from outing_agent.tools.web_search import (
    WEB_SEARCH_TOOL_TYPE,
    found_sources,
    web_search_max_uses,
    web_search_tool,
    web_searches,
)

TARTINE_URL = "https://www.tartinebakery.com/locations"
YELP_URL = "https://www.yelp.com/biz/tartine-bakery-san-francisco"
ENCRYPTED = "EqgfCioIARgBIiQ3YTAwMjY1Mi1mZjM5"
LIVE_INFO = "Open today until 5pm."

SEARCH_BLOCKS = [
    {"type": "text", "text": "Let me check Tartine's hours."},
    {
        "type": "server_tool_use",
        "id": "srvtoolu_01",
        "name": "web_search",
        "input": {"query": "Tartine Bakery San Francisco hours today"},
    },
    {
        "type": "web_search_tool_result",
        "tool_use_id": "srvtoolu_01",
        "content": [
            {
                "type": "web_search_result",
                "url": TARTINE_URL,
                "title": "Locations | Tartine",
                "encrypted_content": ENCRYPTED,
                "page_age": "December 20, 2026",
            },
            {
                "type": "web_search_result",
                "url": YELP_URL,
                "title": "Tartine Bakery - Yelp",
                "encrypted_content": ENCRYPTED,
                "page_age": None,
            },
        ],
    },
    {
        "type": "text",
        "text": "Tartine is open until 5pm today.",
        "citations": [
            {
                "type": "web_search_result_location",
                "url": TARTINE_URL,
                "title": "Locations | Tartine",
                "encrypted_index": "Eo8BCioIAhgBIiQy",
                "cited_text": "Guerrero St: 8am to 5pm daily",
            }
        ],
    },
]


def _message(content, stop_reason="tool_use"):
    return {
        "id": "msg_test",
        "type": "message",
        "role": "assistant",
        "model": config.MODELS["anthropic"],
        "content": content,
        "stop_reason": stop_reason,
        "stop_sequence": None,
        "usage": {
            "input_tokens": 10,
            "output_tokens": 5,
            "server_tool_use": {"web_search_requests": 1},
        },
    }


def _tool_use(name, args, call_id):
    return {"type": "tool_use", "id": call_id, "name": name, "input": args}


def _final(source_urls, live_info=LIVE_INFO):
    return {
        "overview": "Tartine for a morning bun.",
        "kind": "options",
        "recommendations": [
            {
                "place_id": "demo-tartine",
                "order": 1,
                "reason": "The morning bun is the thing to get.",
                "live_info": live_info,
                "source_urls": source_urls,
            }
        ],
        "confidence": 0.95,
        "clarifying_question": "Morning or afternoon?",
    }


@pytest.fixture
def anthropic_api(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-anthropic-key")
    requests: list[dict] = []
    responses: list[dict] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        requests.append(json.loads(request.content))
        return httpx2.Response(200, json=responses[len(requests) - 1])

    def client(**kwargs):
        return httpx2.Client(transport=httpx2.MockTransport(handler), base_url=kwargs["base_url"])

    monkeypatch.setattr("langchain_anthropic.chat_models._get_default_httpx_client", client)
    return requests, responses


def _scripted_run(anthropic_api, source_urls, live_info=LIVE_INFO):
    requests, responses = anthropic_api
    responses.extend(
        [
            _message([_tool_use("search_places", {"query": "Tartine"}, "toolu_1")]),
            _message([_tool_use("get_place_details", {"place_ids": ["demo-tartine"]}, "toolu_2")]),
            _message(SEARCH_BLOCKS, stop_reason="end_turn"),
            _message(
                [_tool_use("LiveRecommendationSet", _final(source_urls, live_info), "toolu_3")]
            ),
        ]
    )
    graph = build_graph(get_chat_model("anthropic"), web_search_max_uses=2)
    result = run_recommendation(
        graph,
        "Is Tartine open right now?",
        uid=DEMO_UID,
        store=FixturePlacesStore(),
        store_kind="fixture",
        provider="anthropic",
        model=config.MODELS["anthropic"],
    )
    return result, requests


def test_agent_requests_carry_the_capped_web_search_tool(anthropic_api):
    _, requests = _scripted_run(anthropic_api, [TARTINE_URL])

    expected = {
        "type": WEB_SEARCH_TOOL_TYPE,
        "name": "web_search",
        "max_uses": 2,
        "allowed_callers": ["direct"],
    }
    assert len(requests) == 4
    for request in requests:
        assert expected in request["tools"]
    assert WEB_SEARCH_NOTE.strip() in str(requests[0]["system"])
    assert LIVE_FINALIZE_NOTE.strip() in requests[3]["messages"][-1]["content"]
    assert requests[3]["tool_choice"] == {"type": "tool", "name": "LiveRecommendationSet"}


def test_search_results_are_sent_back_unchanged_to_finalize(anthropic_api):
    _, requests = _scripted_run(anthropic_api, [TARTINE_URL])

    sent = [
        block
        for message in requests[3]["messages"]
        if message["role"] == "assistant" and isinstance(message["content"], list)
        for block in message["content"]
    ]
    results = [block for block in sent if block["type"] == "web_search_tool_result"]
    assert [row["encrypted_content"] for row in results[0]["content"]] == [ENCRYPTED, ENCRYPTED]
    assert any(block["type"] == "server_tool_use" for block in sent)


def test_live_info_and_its_source_are_added_to_the_reason(anthropic_api):
    result, _ = _scripted_run(anthropic_api, [TARTINE_URL, "https://made-up.example/hours"])

    [rec] = result.recommendations
    assert rec.reason == (
        f"The morning bun is the thing to get. {LIVE_INFO} (Source: tartinebakery.com)"
    )
    assert [source.model_dump() for source in rec.sources] == [
        {"url": TARTINE_URL, "title": "Locations | Tartine"}
    ]
    assert result.sources == rec.sources


def test_web_search_is_logged_as_a_tool_call(anthropic_api):
    result, _ = _scripted_run(anthropic_api, [TARTINE_URL])

    names = [call.name for call in result.tool_calls]
    assert names == ["search_places", "get_place_details", "web_search"]
    search = result.tool_calls[2]
    assert search.args == {"query": "Tartine Bakery San Francisco hours today"}
    assert search.matched == 2
    assert search.source == "model"


def test_live_info_without_a_returned_source_is_dropped(anthropic_api):
    result, _ = _scripted_run(anthropic_api, ["https://made-up.example/hours"])

    [rec] = result.recommendations
    assert rec.reason == "The morning bun is the thing to get."
    assert rec.sources == []
    assert result.sources == []


def test_web_search_tool_is_not_sent_when_disabled(anthropic_api):
    requests, responses = anthropic_api
    final = {**_final([]), "recommendations": []}
    responses.extend(
        [
            _message([{"type": "text", "text": "Nothing to look up."}], stop_reason="end_turn"),
            _message([_tool_use("RecommendationSet", final, "toolu_1")]),
        ]
    )
    graph = build_graph(get_chat_model("anthropic"))

    run_recommendation(
        graph,
        "Is Tartine open right now?",
        uid=DEMO_UID,
        store=FixturePlacesStore(),
        store_kind="fixture",
        provider="anthropic",
        model=config.MODELS["anthropic"],
    )

    assert len(requests) == 2
    for request in requests:
        assert all(tool.get("name") != "web_search" for tool in request["tools"])
    assert "web_search" not in json.dumps(requests[0]["system"])
    assert "web_search" not in requests[1]["messages"][-1]["content"]


def test_found_sources_and_searches_handle_errors():
    error = AIMessage(
        content=[
            {
                "type": "server_tool_use",
                "id": "srv_2",
                "name": "web_search",
                "input": {"query": "q"},
            },
            {
                "type": "web_search_tool_result",
                "tool_use_id": "srv_2",
                "content": {
                    "type": "web_search_tool_result_error",
                    "error_code": "max_uses_exceeded",
                },
            },
        ]
    )
    ok = AIMessage(content=SEARCH_BLOCKS)

    assert [(s.query, s.result_urls) for s in web_searches([error])] == [("q", None)]
    assert found_sources([error]) == {}
    assert list(found_sources([ok])) == [TARTINE_URL, YELP_URL]


def test_a_paused_turn_is_continued_and_never_sent_to_finalize():
    paused = AIMessage(content=SEARCH_BLOCKS[:2], response_metadata={"stop_reason": "pause_turn"})
    state = {"messages": [HumanMessage("hi"), paused], "remaining_steps": 10}

    assert route_after_agent(state) == "agent"
    assert _answered_messages(state["messages"]) == state["messages"][:1]


@pytest.mark.parametrize(
    "enabled, provider, expected",
    [(True, "anthropic", 3), (True, "openai", None), (False, "anthropic", None)],
)
def test_service_enables_web_search_only_when_switched_on(monkeypatch, enabled, provider, expected):
    monkeypatch.setattr(config, "WEB_SEARCH_ENABLED", enabled)
    monkeypatch.setattr(config, "WEB_SEARCH_MAX_USES", 3)

    assert web_search_max_uses(provider) == expected


def test_web_search_tool_definition():
    assert web_search_tool(4) == {
        "type": "web_search_20260318",
        "name": "web_search",
        "max_uses": 4,
        "allowed_callers": ["direct"],
    }


@pytest.mark.parametrize("enabled", [False, True])
def test_only_the_web_search_cases_ever_search(monkeypatch, enabled):
    monkeypatch.setattr(config, "WEB_SEARCH_ENABLED", enabled)

    assert run_evals.eval_providers("both", "web_search") == ["anthropic"]
    assert run_evals.eval_providers("both", "main") == sorted(config.MODELS)
    assert run_evals.eval_web_search_max_uses("anthropic", "web_search") == (
        config.WEB_SEARCH_MAX_USES
    )
    assert run_evals.eval_web_search_max_uses("anthropic", "main") is None
    assert run_evals.eval_web_search_max_uses("anthropic", "holdout") is None
    assert run_evals.eval_web_search_max_uses("openai", "web_search") is None


def _outputs(names, sources=()):
    return {
        "tool_calls": [{"name": name, "args": {}, "source": "model"} for name in names],
        "sources": list(sources),
    }


def test_web_search_when_live_scores_searching_and_not_searching():
    live = {"expects_web_search": True}
    stable = {"expects_web_search": False}

    assert scorers.web_search_when_live(_outputs(["web_search"]), live)["score"] == 1
    assert scorers.web_search_when_live(_outputs(["search_places"]), live)["score"] == 0
    assert scorers.web_search_when_live(_outputs(["search_places"]), stable)["score"] == 1
    assert scorers.web_search_when_live(_outputs(["web_search"]), stable)["score"] == 0
    assert scorers.web_search_when_live(_outputs(["web_search"]), {})["score"] is None


def test_cites_live_sources_needs_a_source_after_a_search():
    live = {"expects_web_search": True}
    source = {"url": TARTINE_URL, "title": "Tartine"}

    assert scorers.cites_live_sources(_outputs(["web_search"], [source]), live)["score"] == 1
    assert scorers.cites_live_sources(_outputs(["web_search"]), live)["score"] == 0
    assert scorers.cites_live_sources(_outputs(["search_places"]), live)["score"] is None
