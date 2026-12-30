"""Runs each tool against the ViceVox Sandbox: `python -m unittest discover tests` in this folder.

VICEVOX_API_KEY is a key of a workspace that has a sandbox account, and VICEVOX_HANDLE is the handle of
that account. Without the key, only the tests that need no network run.
"""

import importlib
import os
import sys
import unittest
import uuid
from pathlib import Path

import yaml

ROOT = Path(__file__).parents[1]
sys.path.insert(0, str(ROOT))

from dify_plugin import Tool
from dify_plugin.errors.tool import ToolProviderCredentialValidationError

from provider.vicevox import ViceVoxProvider
from vicevox_api import client

KEY = os.environ.get("VICEVOX_API_KEY", "")
HANDLE = os.environ.get("VICEVOX_HANDLE", "demo")
LOGO = "https://vicevox.com/icons/icon-512.png"


def tool_class(name: str) -> type[Tool]:
    module = importlib.import_module(f"tools.{name}")
    return next(
        value for value in vars(module).values()
        if isinstance(value, type) and issubclass(value, Tool) and value is not Tool
    )


def run_tool(name: str, key: str = KEY, **parameters):
    """The variables and the JSON of the tool."""
    variables, answer = {}, None
    for message in tool_class(name).from_credentials({"api_key": key}).invoke(parameters):
        if message.type.value == "variable":
            variables[message.message.variable_name] = message.message.variable_value
        elif message.type.value == "json":
            answer = message.message.json_object
    return variables, answer


class FilesTest(unittest.TestCase):
    def test_the_address_is_fixed(self):
        self.assertEqual(client.API_URL, "https://api.vicevox.com")

    def test_the_yaml_files(self):
        provider = yaml.safe_load((ROOT / "provider/vicevox.yaml").read_text())
        files = {str(path.relative_to(ROOT)) for path in (ROOT / "tools").glob("*.yaml")}
        self.assertEqual(set(provider["tools"]), files)
        for file in files:
            tool = yaml.safe_load((ROOT / file).read_text())
            self.assertEqual(tool["identity"]["name"], Path(file).stem)
            self.assertTrue((ROOT / tool["extra"]["python"]["source"]).is_file())

    def test_ids_are_checked_before_a_request(self):
        for value in ("", "../me", None):
            with self.assertRaisesRegex(client.ViceVoxError, "must be an ID"):
                run_tool("read_notifications", key="btk1_x", account_id=value)


@unittest.skipUnless(KEY, "VICEVOX_API_KEY is not set")
class SandboxTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        accounts = run_tool("list_accounts", platform="sandbox")[1]["accounts"]
        cls.account = next(account["id"] for account in accounts if account["handle"] == HANDLE)
        cls.tag = uuid.uuid4().hex[:8]

    def refused(self, name: str, **parameters) -> str:
        with self.assertRaises(client.ViceVoxError) as caught:
            run_tool(name, **parameters)
        self.assertNotIn(KEY, str(caught.exception))
        return str(caught.exception)

    def test_credentials(self):
        ViceVoxProvider().validate_credentials({"api_key": f" {KEY} "})
        for key in ("", "btk1_wrong"):
            with self.assertRaises(ToolProviderCredentialValidationError):
                ViceVoxProvider().validate_credentials({"api_key": key})

    def test_accounts(self):
        self.assertEqual(run_tool("list_accounts", platform="x")[1]["accounts"], [])

    def test_posts(self):
        text = f"Dify {self.tag}"
        first, _ = run_tool("create_post", account_id=self.account, text=text, title="", idempotency_key=self.tag)
        again, _ = run_tool("create_post", account_id=self.account, text=text, idempotency_key=self.tag)
        self.assertEqual(first["status"], "succeeded")
        self.assertEqual(first["action_id"], again["action_id"])
        self.assertEqual(run_tool("get_post", account_id=self.account, target=first["url"])[1]["item"]["text"], text)
        self.assertEqual(run_tool("get_action", action_id=first["action_id"])[0]["url"], first["url"])
        self.assertEqual(len(run_tool("read_posts", account_id=self.account, limit=3)[1]["items"]), 3)
        found = run_tool("read_posts", account_id=self.account, query="coffee", limit=1)[1]["items"][0]
        self.assertIn("coffee", found["text"])
        reply, _ = run_tool("reply", account_id=self.account, target=found["url"], text=f"Reply {self.tag}")
        self.assertTrue(reply["url"])
        for kind in ("like", "bookmark", "repost"):
            run_tool("engage", account_id=self.account, kind=kind, target=found["url"])
        self.assertIn("one of", self.refused("engage", account_id=self.account, kind="report", target=found["url"]))

    def test_media(self):
        with_media, _ = run_tool("create_post", account_id=self.account, text=f"Media {self.tag}", media_urls=f"{LOGO},\n")
        self.assertEqual(with_media["status"], "succeeded")
        error = self.refused("create_post", account_id=self.account, text="x", media_urls="https://vicevox.com/robots.txt")
        self.assertIn("could not import", error)

    def test_later(self):
        later, answer = run_tool("create_post", account_id=self.account, text=f"Later {self.tag}", run_at="2027-01-10T09:00:00Z")
        self.assertEqual((later["status"], later["url"]), ("scheduled", ""))
        client.Client({"api_key": KEY}).post(f"/v1/actions/{answer['action_id']}/cancel")

    def test_people_and_messages(self):
        self.assertEqual(run_tool("get_profile", account_id=self.account, user="")[1]["profile"]["handle"], HANDLE)
        # Each sandbox account has its own sample people.
        found = run_tool("read_posts", account_id=self.account, query="coffee", limit=1)[1]["items"][0]
        person = f"@{found['author_handle']}"
        for kind in ("follow", "unfollow"):
            run_tool("engage", account_id=self.account, kind=kind, target=person)
        run_tool("send_message", account_id=self.account, to=person, text=f"Hello {self.tag}")
        messages = run_tool("read_messages", account_id=self.account, conversation=person, limit=5)[1]["items"]
        self.assertIn(f"Hello {self.tag}", [message["text"] for message in messages])
        self.assertTrue(run_tool("read_messages", account_id=self.account, limit=5)[1]["items"])
        self.assertTrue(run_tool("read_notifications", account_id=self.account, limit=5)[1]["items"])

    def test_any_action(self):
        done, _ = run_tool("run_action", account_id=self.account, type="update_profile", parameters='{"bio": "Test account"}')
        self.assertEqual(done["status"], "succeeded")
        self.assertIn("JSON object", self.refused("run_action", account_id=self.account, type="like", parameters="[1]"))
        self.assertIn("invalid_input", self.refused("create_post", account_id=self.account, text=" "))
        self.assertIn("not_found", self.refused("reply", account_id=self.account, target="https://example.com/x", text="x"))


if __name__ == "__main__":
    unittest.main()
