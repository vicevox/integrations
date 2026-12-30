"""The ViceVox REST API: https://vicevox.com/docs."""

import time
from typing import Any
from uuid import UUID

import requests

API_URL = "https://api.vicevox.com"
# The API holds a request until the action ends, at most this long.
WAIT_SECONDS = 45
TIMEOUT_SECONDS = 70
MEDIA_DEADLINE_SECONDS = 90
POLL_PAUSE_SECONDS = 1


class ViceVoxError(Exception):
    """A text for the person who runs the tool. It never has the API key."""


class Client:
    def __init__(self, credentials: dict[str, Any]):
        key = str(credentials.get("api_key") or "").strip()
        if not key:
            raise ViceVoxError("Enter an API key. Make one in ViceVox under Developers.")
        self._headers = {"Authorization": f"Bearer {key}", "Accept": "application/json"}

    def get(self, path: str, query: dict[str, Any] | None = None) -> Any:
        return self._send("GET", path, params=query)

    def post(self, path: str, body: dict[str, Any] | None = None, headers: dict[str, str] | None = None) -> Any:
        return self._send("POST", path, json=body, headers=headers)

    def run(self, account_id: Any, body: dict[str, Any], key: Any = None) -> dict[str, Any]:
        """Runs one action on an account. An action that needs more time comes back unfinished."""
        account = path_id(account_id, "Account ID")
        key = str(key or "").strip()
        body = filled(body)
        if "run_at" not in body:  # The API answers at once for a later action, and refuses a wait.
            body["wait"] = WAIT_SECONDS
        return ended(self.post(f"/v1/accounts/{account}/actions", body, {"Idempotency-Key": key} if key else None))

    def media(self, account_id: Any, urls: Any) -> list[str]:
        """Lets ViceVox download the files, and gives their IDs in the media library."""
        sources = [part for part in str(urls or "").replace(",", " ").split() if part]
        if not sources:
            return []
        account = self.get(f"/v1/accounts/{path_id(account_id, 'Account ID')}")
        workspace = f"/v1/workspaces/{account['workspace_id']}"
        deadline = time.monotonic() + MEDIA_DEADLINE_SECONDS
        jobs = [self.post(f"{workspace}/media-imports", {"source_url": url}) for url in sources]
        return [self._imported(workspace, job, deadline) for job in jobs]

    def _imported(self, workspace: str, job: dict[str, Any], deadline: float) -> str:
        while job["status"] != "succeeded":
            if job["status"] in ("failed", "canceled") or time.monotonic() > deadline:
                reason = job.get("failure_code") or job["status"]
                raise ViceVoxError(f"ViceVox could not import {job['source_url']}: {reason}")
            time.sleep(POLL_PAUSE_SECONDS)
            job = self.get(f"{workspace}/media-imports/{job['id']}")
        path = f"{workspace}/media/{job['media_asset_id']}"
        while (asset := self.get(path))["status"] != "ready":
            if asset["status"] == "failed" or time.monotonic() > deadline:
                reason = asset.get("failure_code") or asset["status"]
                raise ViceVoxError(f"ViceVox could not use {job['source_url']}: {reason}")
            time.sleep(POLL_PAUSE_SECONDS)
        return job["media_asset_id"]

    def _send(self, method: str, path: str, headers: dict[str, str] | None = None, **request: Any) -> Any:
        try:
            response = requests.request(
                method,
                API_URL + path,
                headers={**self._headers, **(headers or {})},
                timeout=TIMEOUT_SECONDS,
                allow_redirects=False,
                **request,
            )
        except requests.RequestException as error:
            raise ViceVoxError(f"ViceVox did not answer ({type(error).__name__}). Try again later.") from None
        try:
            answer = response.json()
        except ValueError:
            answer = None
        if response.ok and answer is not None:
            return answer
        raise ViceVoxError(_error_text(response, answer))


def ended(action: dict[str, Any]) -> dict[str, Any]:
    """The action, unless it failed. Then its error, in the words of the API."""
    if action["status"] in ("failed", "canceled"):
        error = action.get("error") or {"code": action["status"], "message": "The action was canceled"}
        raise ViceVoxError(f"{error['message']} ({error['code']})")
    return action


def _error_text(response: requests.Response, answer: Any) -> str:
    detail = answer.get("detail") or answer.get("title") if isinstance(answer, dict) else None
    if not detail:
        return f"ViceVox answered with the status {response.status_code}. Try again later."
    text = f"{detail} ({answer.get('code', response.status_code)})"
    wait = response.headers.get("Retry-After")
    return f"{text}. Try again in {wait} seconds." if wait else text


def path_id(value: Any, name: str) -> str:
    """An ID goes into the address, so it must be a UUID and nothing else."""
    try:
        return str(UUID(str(value).strip()))
    except ValueError:
        raise ViceVoxError(f"{name} must be an ID from ViceVox, such as 0199a1b2-1111-7000-8000-000000000009.") from None


def filled(values: dict[str, Any]) -> dict[str, Any]:
    """Leaves out the parameters that a person or a model left empty."""
    cleaned = {key: value.strip() if isinstance(value, str) else value for key, value in values.items()}
    return {key: value for key, value in cleaned.items() if value not in (None, "", [])}
