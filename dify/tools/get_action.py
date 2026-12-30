from typing import Any

from dify_plugin import Tool

from vicevox_api.client import WAIT_SECONDS, Client, ended, path_id
from vicevox_api.messages import Messages, action_messages


class GetAction(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Messages:
        action_id = path_id(tool_parameters.get("action_id"), "Action ID")
        action = Client(self.runtime.credentials).get(f"/v1/actions/{action_id}", {"wait": WAIT_SECONDS})
        yield from action_messages(self, ended(action))
