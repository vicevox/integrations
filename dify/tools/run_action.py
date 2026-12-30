import json
from typing import Any

from dify_plugin import Tool

from vicevox_api.client import Client, ViceVoxError
from vicevox_api.messages import Messages, action_messages


class RunAction(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Messages:
        try:
            parameters = json.loads(str(tool_parameters.get("parameters") or "{}"))
        except ValueError:
            parameters = None
        if not isinstance(parameters, dict):
            raise ViceVoxError('Parameters must be a JSON object, such as {"bio": "Coffee roaster in Oslo"}.')
        body = {**parameters, "type": tool_parameters.get("type")}
        account = tool_parameters.get("account_id")
        action = Client(self.runtime.credentials).run(account, body, tool_parameters.get("idempotency_key"))
        yield from action_messages(self, action)
