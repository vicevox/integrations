"""Installs a packed plugin in Dify and runs workflows against the ViceVox Sandbox.

Usage: dify.py DIFY_API PACKAGE, with the environment of dify.sh.
"""

import base64
import itertools
import json
import os
import sys
import time
import uuid
from pathlib import Path

import requests

url, package = sys.argv[1] + "/console/api", Path(sys.argv[2])
session = requests.Session()
EMAIL, PASSWORD = "admin@example.com", "northfield-desk-1"
PROVIDER = "vicevox/vicevox/vicevox"
KEY, HANDLE = os.environ["VICEVOX_API_KEY"], os.environ["VICEVOX_HANDLE"]
TAG = uuid.uuid4().hex[:8]


def call(method: str, path: str, **request) -> dict:
    csrf = session.cookies.get("csrf_token")
    response = session.request(method, url + path, headers={"X-CSRF-Token": csrf} if csrf else {}, timeout=120, **request)
    assert response.ok, f"{method} {path}: {response.status_code} {response.text[:600]}"
    return response.json() if response.content else {}


call("POST", "/setup", json={"email": EMAIL, "name": "Sam", "password": PASSWORD})
login = {"email": EMAIL, "password": base64.b64encode(PASSWORD.encode()).decode()}
call("POST", "/login", json=login)

with package.open("rb") as file:
    uploaded = call("POST", "/workspaces/current/plugin/upload/pkg", files={"pkg": file})
identifier = uploaded["unique_identifier"]
installed = call("POST", "/workspaces/current/plugin/install/pkg", json={"plugin_unique_identifiers": [identifier]})
for _ in range(150):
    if installed.get("all_installed"):
        break
    task = call("GET", f"/workspaces/current/plugin/tasks/{installed['task_id']}")["task"]
    assert task["status"] != "failed", task
    if task["status"] == "success":
        break
    time.sleep(2)
print("ok   installed", identifier.split("@")[0])

builtin = f"/workspaces/current/tool-provider/builtin/{PROVIDER}"
wrong = session.post(
    f"{url}{builtin}/add", json={"type": "api-key", "name": "Wrong", "credentials": {"api_key": "btk1_wrong"}},
    headers={"X-CSRF-Token": session.cookies.get("csrf_token")}, timeout=60,
)
assert not wrong.ok and "401" in wrong.text, wrong.text
call("POST", f"{builtin}/add", json={"type": "api-key", "name": "Test", "credentials": {"api_key": KEY}})
tools = call("GET", f"{builtin}/tools")
assert len(tools) == 12, [tool["name"] for tool in tools]
print("ok   a wrong key is refused, a good one is saved, and the twelve tools are there")


def tool_node(name: str, parameters: dict) -> dict:
    """A value is a text, or a list with the node and the variable that gives it."""
    return {
        "id": name,
        "type": "custom",
        "position": {"x": 0, "y": 0},
        "data": {
            "type": "tool", "title": name, "provider_id": PROVIDER, "provider_type": "builtin", "provider_name": PROVIDER,
            "tool_name": name, "tool_label": name, "tool_configurations": {}, "tool_node_version": "2",
            "tool_parameters": {
                key: {"type": "variable" if isinstance(value, list) else "constant", "value": value}
                for key, value in parameters.items()
            },
        },
    }


def run_workflow(nodes: list[dict], outputs: dict[str, list[str]]) -> dict:
    app = call("POST", "/apps", json={"name": "Test", "mode": "workflow", "icon_type": "emoji", "icon": "x", "icon_background": "#fff"})
    start = {"id": "start", "type": "custom", "position": {"x": 0, "y": 0}, "data": {"type": "start", "title": "Start", "variables": []}}
    end = {
        "id": "end", "type": "custom", "position": {"x": 0, "y": 0},
        "data": {"type": "end", "title": "End", "outputs": [{"variable": name, "value_selector": source} for name, source in outputs.items()]},
    }
    line = [start, *nodes, end]
    edges = [
        {"id": str(uuid.uuid4()), "source": a["id"], "target": b["id"], "sourceHandle": "source", "targetHandle": "target", "type": "custom",
         "data": {"sourceType": a["data"]["type"], "targetType": b["data"]["type"]}}
        for a, b in itertools.pairwise(line)
    ]
    draft = f"/apps/{app['id']}/workflows/draft"
    call("POST", draft, json={"graph": {"nodes": line, "edges": edges}, "features": {}})
    response = session.post(
        url + draft + "/run", json={"inputs": {}, "files": []}, stream=True, timeout=180,
        headers={"X-CSRF-Token": session.cookies.get("csrf_token")},
    )
    assert response.ok, response.text
    for raw in response.iter_lines():
        if raw.startswith(b"data:"):
            event = json.loads(raw[5:])
            if event["event"] == "workflow_finished":
                return event["data"]
    raise AssertionError("The workflow did not finish.")


session_api = requests.Session()
session_api.headers["Authorization"] = f"Bearer {KEY}"
API = os.environ.get("VICEVOX_API", "https://api.vicevox.com")
accounts = [
    account
    for space in session_api.get(f"{API}/v1/agency/workspaces", timeout=60).json()
    for account in session_api.get(f"{API}/v1/workspaces/{space['id']}/accounts", timeout=60).json()["accounts"]
]
ACCOUNT = next(a["id"] for a in accounts if a["platform"] == "sandbox" and a["handle"] == HANDLE)
post = {"account_id": ACCOUNT, "text": f"Dify {TAG}", "idempotency_key": ["sys", "workflow_run_id"]}

result = run_workflow(
    [
        tool_node("create_post", post),
        tool_node("get_action", {"action_id": ["create_post", "action_id"]}),
        tool_node("reply", {"account_id": ACCOUNT, "target": ["get_action", "url"], "text": f"Reply {TAG}"}),
    ],
    {"status": ["create_post", "status"], "url": ["get_action", "url"], "reply": ["reply", "url"]},
)
assert result["status"] == "succeeded", result
assert result["outputs"]["status"] == "succeeded", result["outputs"]
assert all(result["outputs"][name].startswith("https://vicevox.com/sandbox/") for name in ("url", "reply")), result["outputs"]
print("ok   a workflow posts, reads the action and replies to the post")

result = run_workflow([tool_node("create_post", {**post, "text": " "})], {"url": ["create_post", "url"]})
assert result["status"] == "failed" and "needs `text`" in result["error"], result
assert KEY not in json.dumps(result)
print("ok   a refused post stops the workflow with the reason")
