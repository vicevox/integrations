from typing import Any

from dify_plugin import Tool

from vicevox_api.client import Client
from vicevox_api.messages import Messages, read_messages


class ReadMessages(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Messages:
        conversation = str(tool_parameters.get("conversation") or "").strip()
        body = {"type": "read_conversation", "conversation": conversation} if conversation else {"type": "list_conversations"}
        body["limit"] = tool_parameters.get("limit")
        action = Client(self.runtime.credentials).run(tool_parameters.get("account_id"), body)
        yield from read_messages(self, action)
