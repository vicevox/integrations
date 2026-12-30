from typing import Any

from dify_plugin import Tool

from vicevox_api.client import Client
from vicevox_api.messages import Messages

SHOWN = ("id", "platform", "handle", "label", "status", "actions")


class ListAccounts(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Messages:
        client = Client(self.runtime.credentials)
        platform = str(tool_parameters.get("platform") or "").strip().lower()
        accounts = [
            {**{key: account[key] for key in SHOWN}, "workspace": workspace["name"]}
            for workspace in client.get("/v1/agency/workspaces")
            for account in client.get(f"/v1/workspaces/{workspace['id']}/accounts")["accounts"]
            if platform in ("", account["platform"])
        ]
        yield self.create_json_message({"accounts": accounts})
