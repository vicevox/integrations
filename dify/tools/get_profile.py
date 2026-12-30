from typing import Any

from dify_plugin import Tool

from vicevox_api.client import Client
from vicevox_api.messages import Messages, read_messages


class GetProfile(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Messages:
        body = {"type": "read_profile", "user": tool_parameters.get("user")}
        action = Client(self.runtime.credentials).run(tool_parameters.get("account_id"), body)
        yield from read_messages(self, action)
