from typing import Any

from dify_plugin import Tool

from vicevox_api.client import Client
from vicevox_api.messages import Messages, read_messages


class ReadPosts(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Messages:
        query = str(tool_parameters.get("query") or "").strip()
        body = {"type": "search", "kind": "posts", "query": query} if query else {"type": "read_feed"}
        body["limit"] = tool_parameters.get("limit")
        action = Client(self.runtime.credentials).run(tool_parameters.get("account_id"), body)
        yield from read_messages(self, action)
