from typing import Any

from dify_plugin import Tool

from vicevox_api.client import Client
from vicevox_api.messages import Messages, action_messages


class CreatePost(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Messages:
        client = Client(self.runtime.credentials)
        account = tool_parameters.get("account_id")
        fields = {key: tool_parameters.get(key) for key in ("text", "title", "destination", "run_at")}
        media = client.media(account, tool_parameters.get("media_urls"))
        action = client.run(account, {"type": "post", **fields, "media": media}, tool_parameters.get("idempotency_key"))
        yield from action_messages(self, action)
