from typing import Any

from dify_plugin import ToolProvider
from dify_plugin.errors.tool import ToolProviderCredentialValidationError

from vicevox_api.client import Client, ViceVoxError


class ViceVoxProvider(ToolProvider):
    def _validate_credentials(self, credentials: dict[str, Any]) -> None:
        try:
            Client(credentials).get("/v1/me")
        except ViceVoxError as error:
            raise ToolProviderCredentialValidationError(str(error)) from None
