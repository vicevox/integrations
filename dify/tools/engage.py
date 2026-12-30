from typing import Any

from dify_plugin import Tool

from vicevox_api.client import Client, ViceVoxError
from vicevox_api.messages import Messages, action_messages

# The action types of this tool, and the field that names the post or the person.
TARGET_FIELD = {"like": "target", "bookmark": "target", "repost": "target", "follow": "user", "unfollow": "user"}


class Engage(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Messages:
        kind = str(tool_parameters.get("kind"))
        if kind not in TARGET_FIELD:
            raise ViceVoxError(f"What to do must be one of {', '.join(TARGET_FIELD)}.")
        body = {"type": kind, TARGET_FIELD[kind]: tool_parameters.get("target")}
        action = Client(self.runtime.credentials).run(tool_parameters.get("account_id"), body)
        yield from action_messages(self, action)
