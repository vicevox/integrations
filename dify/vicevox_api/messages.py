"""What the tools give to a workflow or an agent."""

from collections.abc import Generator
from typing import Any

from dify_plugin import Tool
from dify_plugin.entities.tool import ToolInvokeMessage

Messages = Generator[ToolInvokeMessage, None, None]


def action_messages(tool: Tool, action: dict[str, Any]) -> Messages:
    """The state of an action, and its result. A challenge says what a person must do."""
    result = action.get("result") or {}
    yield tool.create_variable_message("action_id", action["id"])
    yield tool.create_variable_message("status", action["status"])
    yield tool.create_variable_message("url", str(result.get("url") or ""))
    answer = {"action_id": action["id"], "type": action["type"], "status": action["status"], "result": result}
    if action.get("challenge"):
        answer["challenge"] = action["challenge"]
    yield tool.create_json_message(answer)


def read_messages(tool: Tool, action: dict[str, Any]) -> Messages:
    """The result of a read. One that has not ended gives its ID, for Get an action."""
    if action["status"] != "succeeded":
        yield from action_messages(tool, action)
        return
    yield tool.create_json_message(action["result"])
