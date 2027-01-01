import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { acme, demo, KEY } from "./api.mjs";
import { world } from "./cli.mjs";

const problem = (status, code, more) => [status, { status, code, title: code, detail: `It is ${code}`, ...more }];
const actions = "POST /v1/accounts/:id/actions";

describe("vicevox", { concurrency: true }, () => {
  it("shows the help, the version and the guide", async (t) => {
    const { cli } = await world(t, { key: null });
    const [help, version, command, guide] = await Promise.all([
      cli([]),
      cli(["--version"]),
      cli(["post", "--help"]),
      cli(["instructions"]),
    ]);
    assert.match(help.out, /vicevox instructions/);
    const { version: expected } = JSON.parse(await readFile(new URL("../package.json", import.meta.url)));
    assert.equal(version.out.trim(), expected);
    assert.match(command.out, /--idempotency-key KEY/);
    const text = await readFile(new URL("../instructions.md", import.meta.url), "utf8");
    // Git can check the file out with other line ends at the end of the last line.
    assert.equal(guide.out.trimEnd(), text.trimEnd());
  });

  it("explains a wrong command with exit code 2", async (t) => {
    const { cli } = await world(t);
    const runs = await Promise.all([
      cli(["tweet"]),
      cli(["post"]),
      cli(["post", "two", "words"]),
      cli(["post", "a", "--nope"]),
      cli(["post", "a", "--timeout", "soon"]),
      cli(["run", "post", "{text"]),
      cli(["alerts", "create"]),
    ]);
    for (const { code, err } of runs) {
      assert.equal(code, 2, err);
      assert.notEqual(err, "");
    }
    assert.match(runs[1].err, /text is missing/);
  });

  it("asks for a sign-in with exit code 3", async (t) => {
    const signedOut = await world(t, { key: null });
    const wrongKey = await world(t, { key: "btk1_wrong" });
    const [none, wrong, json] = await Promise.all([
      signedOut.cli(["accounts"]),
      wrongKey.cli(["accounts"]),
      wrongKey.cli(["accounts", "--json"]),
    ]);
    assert.deepEqual([none.code, wrong.code], [3, 3]);
    assert.match(none.err, /vicevox sandbox/);
    assert.equal(JSON.parse(json.out).error.code, "invalid_api_key");
  });

  it("makes one sandbox and gives it back", async (t) => {
    const { cli, state, credentials } = await world(t, { key: null, accounts: [] });
    const first = await cli(["sandbox"]);
    assert.equal(first.code, 0, first.err);
    assert.match(first.out, /sandbox\/demo is ready/);
    assert.match(first.out, /register#token=claim/);
    // Windows has no such bits: there the folder of the user keeps others out.
    if (process.platform !== "win32") assert.equal((await stat(credentials)).mode & 0o777, 0o600);
    const again = await cli(["sandbox", "--json"]);
    assert.equal(JSON.parse(again.out).account.handle, "demo");
    assert.equal(state.sandboxes, 1);
    assert.equal(state.accounts.length, 1);
    assert.doesNotMatch(first.out + again.out, /btk1_/);

    // Nobody claimed it, so the key stops.
    state.keys.delete("btk1_sandbox_1");
    const check = await cli(["check"]);
    assert.equal(check.code, 3);
    const next = await cli(["sandbox"]);
    assert.equal(next.code, 0, next.err);
    assert.equal(state.sandboxes, 2);
  });

  it("adds the sandbox account to the workspace of a real key", async (t) => {
    const { cli, state } = await world(t, { accounts: [acme] });
    const { code, out } = await cli(["sandbox"]);
    assert.equal(code, 0);
    assert.doesNotMatch(out, /register#token/);
    assert.equal(state.sandboxes, 0);
    assert.equal(state.accounts.length, 2);
  });

  it("saves a key from stdin and removes it", async (t) => {
    const { cli, credentials } = await world(t, { key: null });
    const [bad, refused] = [await cli(["login", "--with-key"], { input: "hello" }), await cli(["login", "--with-key"], { input: "btk1_no" })];
    assert.deepEqual([bad.code, refused.code], [2, 3]);
    await assert.rejects(stat(credentials));
    const good = await cli(["login", "--with-key"], { input: `${KEY}\n` });
    assert.equal(good.code, 0, good.err);
    assert.equal((await cli(["accounts"])).code, 0);
    assert.equal((await cli(["logout"])).code, 0);
    assert.equal((await cli(["accounts"])).code, 3);
  });

  it("says what is ready and what is missing", async (t) => {
    const signedOut = { ...acme, status: "signed_out" };
    const [ready, plan, out] = await Promise.all([
      world(t, { accounts: [demo, acme] }),
      world(t, {
        accounts: [acme],
        routes: {
          [actions]: () => problem(402, "subscription_required", { upgrade: "https://vicevox.com/app/billing" }),
        },
      }),
      world(t, { accounts: [signedOut] }),
    ]);
    const runs = await Promise.all([ready, plan, out].map(({ cli }) => cli(["check"])));
    assert.deepEqual(runs.map(({ code }) => code), [0, 4, 4]);
    assert.match(runs[1].out, /vicevox\.com\/app\/billing/);
    assert.match(runs[2].out, /vicevox connect --account/);
  });

  it("finds the account that a command means", async (t) => {
    const { cli, state } = await world(t, { accounts: [demo, acme] });
    const names = [acme.id, "acme", "@acme", "x/acme", "x/@acme", "Brand main"];
    const runs = await Promise.all(names.map((name) => cli(["post", "Hi", "--account", name])));
    for (const { code, err } of runs) assert.equal(code, 0, err);
    const posts = state.requests.filter(({ path }) => path.endsWith("/actions"));
    assert.deepEqual(new Set(posts.map(({ path }) => path)), new Set([`/v1/accounts/${acme.id}/actions`]));
    const [none, wrong] = await Promise.all([cli(["post", "Hi"]), cli(["post", "Hi", "--account", "nobody"])]);
    assert.deepEqual([none.code, wrong.code], [2, 2]);
    assert.match(none.err, /sandbox\/demo/);
  });

  it("posts, and sends each parameter as the API takes it", async (t) => {
    const { cli, state } = await world(t);
    const post = await cli(["post", "-", "--idempotency-key", "launch-1", "--allow-duplicate"], { input: "It's live\n" });
    assert.equal(post.out, "post: https://vicevox.com/sandbox/demo/p2\n");
    const { body, headers } = state.requests.at(-1);
    assert.deepEqual(body, { type: "post", text: "It's live", allow_duplicate: true, wait: 60 });
    assert.equal(headers["idempotency-key"], "launch-1");
    assert.match(headers["user-agent"], /^vicevox-cli\//);

    await cli(["run", "search", "--query", "10", "--limit", "5"]);
    assert.deepEqual(state.requests.at(-1).body, { type: "search", query: "10", limit: 5, wait: 60 });
    await cli(["run", "post", '{"text":"a","thread":["b"]}', "--no-wait"]);
    assert.deepEqual(state.requests.at(-1).body, { type: "post", text: "a", thread: ["b"] });
    await cli(["run", "post", '{"text":"a","run_at":"2027-02-01T10:00:00Z"}']);
    assert.equal(state.requests.at(-1).body.wait, undefined);
    const valid = await cli(["post", "Hi", "--validate"]);
    assert.match(valid.out, /Nothing was sent/);
  });

  it("uploads the media of a post", async (t) => {
    const asset = { id: "0199d6a4-6f1e-7c1a-9b1e-000000000400", failure_code: null };
    let reads = 0;
    const { cli, state, home, origin } = await world(t, {
      routes: {
        "POST /v1/workspaces/:id/media": () => [
          201,
          {
            outcome: "upload_required",
            asset: { ...asset, status: "uploading" },
            upload_url: `${origin}/storage?signature=1`,
            required_headers: { "content-type": "image/png", "x-amz-checksum": "1" },
            finalize_url: "/v1/finalize",
          },
        ],
        "PUT /storage": () => [200],
        "POST /v1/finalize": () => [200, { ...asset, status: "processing" }],
        [`GET /v1/workspaces/:id/media/${asset.id}`]: () => [200, { ...asset, status: (reads += 1) > 0 && "ready" }],
      },
    });
    await writeFile(join(home, "launch.png"), "picture");
    const { code, err } = await cli(["post", "Hi", "--media", "launch.png", "--alt", "The theme"]);
    assert.equal(code, 0, err);
    const [intent, put, finalize] = state.requests.filter(({ path }) => /media$|storage|finalize/.test(path));
    assert.equal(intent.body.checksum_sha256, createHash("sha256").update("picture").digest("hex"));
    assert.equal(put.body, "picture");
    assert.equal(put.headers["x-amz-checksum"], "1");
    assert.equal(put.headers.authorization, undefined);
    assert.equal(finalize.method, "POST");
    assert.deepEqual(state.requests.at(-1).body.media, [{ id: asset.id, alt: "The theme" }]);
    const wrong = await Promise.all([
      cli(["post", "Hi", "--media", "no.png"]),
      cli(["post", "Hi", "--media", "notes.txt"]),
      cli(["post", "Hi", "--alt", "The theme"]),
    ]);
    assert.deepEqual(wrong.map((run) => run.code), [2, 2, 2]);
  });

  it("gives an exit code for each end of an action", async (t) => {
    const ends = [
      [{ status: "failed", error: { code: "rejected", message: "Too long" } }, 1, /Too long \(rejected\)/],
      [
        {
          status: "needs_input",
          challenge: { kind: "email_code", message: "Enter the code", sign_in_url: "https://vicevox.com/connect/bts_1" },
        },
        4,
        /connect\/bts_1/,
      ],
      [{ status: "needs_approval" }, 4, /approves/],
      [{ status: "scheduled" }, 0, /planned/],
    ];
    await Promise.all(
      ends.map(async ([end, expected, message]) => {
        const it = await world(t, { routes: { [actions]: () => [202, it.actionOf(end)] } });
        const { code, out } = await it.cli(["post", "Hi"]);
        assert.equal(code, expected, out);
        assert.match(out, message);
      }),
    );
  });

  it("follows an action that takes longer, and stops at the timeout", async (t) => {
    const slow = await world(t, { routes: { [actions]: () => [202, slow.actionOf({ status: "running" })] } });
    const done = await slow.cli(["post", "Hi", "--json"]);
    assert.equal(JSON.parse(done.out).status, "succeeded");
    assert.equal(slow.state.requests.at(-1).query.get("wait"), "60");
    const stuck = await world(t, {
      routes: { [actions]: () => [202, stuck.actionOf({ status: "running" })] },
    });
    const ended = await stuck.cli(["post", "Hi", "--timeout", "0"]);
    assert.equal(ended.code, 5);
    assert.match(ended.out, /Do not send it again/);
  });

  it("answers a question of the platform", async (t) => {
    const { cli, state } = await world(t);
    const { code, err } = await cli(["answer", demo.id, "123456"]);
    assert.equal(code, 0, err);
    const sent = state.requests.find(({ path }) => path.endsWith("/answer"));
    assert.deepEqual(sent.body, { answer: "123456" });
  });

  it("explains a refusal, and says when a person must act", async (t) => {
    const refusals = [
      [problem(402, "usage_limit", { upgrade: "https://vicevox.com/app/billing" }), 4, /app\/billing/],
      [problem(409, "duplicate_text", { action_id: demo.id }), 1, /vicevox action 0199/],
      [problem(422, "unsupported"), 1, /It is unsupported/],
      [[...problem(429, "account_limit", { retry_at: "2027-01-02T00:00:00Z" }), { "retry-after": "3600" }], 1, /2027-01-02/],
      [problem(403, "sandbox_key"), 1, /vicevox login/],
    ];
    await Promise.all(
      refusals.map(async ([answer, expected, message]) => {
        const { cli, state } = await world(t, { routes: { [actions]: () => answer } });
        const { code, err } = await cli(["post", "Hi"]);
        assert.equal(code, expected, err);
        assert.match(err, message);
        assert.equal(state.requests.filter(({ path }) => path.endsWith("/actions")).length, 1);
      }),
    );
  });

  it("sends a write again with the same key when the server was away", async (t) => {
    let tries = 0;
    const it = await world(t, {
      routes: {
        [actions]: () => {
          tries += 1;
          return tries === 1 ? [503, {}, { "retry-after": "0" }] : [200, it.actionOf({ result: { type: "done" } })];
        },
      },
    });
    const { code } = await it.cli(["post", "Hi"]);
    assert.equal(code, 0);
    const keys = it.state.requests.filter(({ path }) => path.endsWith("/actions")).map(({ headers }) => headers["idempotency-key"]);
    assert.equal(keys.length, 2);
    assert.equal(keys[0], keys[1]);
  });

  it("gives the owner a link to sign in", async (t) => {
    const { cli, state } = await world(t, { accounts: [acme] });
    const [added, again, sandbox] = await Promise.all([
      cli(["connect", "x", "--label", "Second"]),
      cli(["connect", "--account", "x/acme"]),
      cli(["connect", "sandbox"]),
    ]);
    for (const { code, out } of [added, again]) {
      assert.equal(code, 0);
      assert.match(out, /connect\/bts_link/);
    }
    assert.equal(sandbox.code, 2);
    const { body } = state.requests.find(({ method, path }) => method === "POST" && path.endsWith("/accounts"));
    assert.deepEqual(body, { platform: "x", label: "Second", connect: { method: "live" } });
    const waited = await cli(["connect", "--account", "x/acme", "--wait"]);
    assert.equal(waited.code, 0, waited.err);
    assert.match(waited.out, /x\/acme is signed in/);
  });

  it("makes an alert and reads each event once", async (t) => {
    const { cli, state } = await world(t);
    const early = await cli(["events", "--wait"]);
    assert.equal(early.code, 1);
    assert.match(early.err, /alerts create/);
    const made = await cli(["alerts", "create", "--events", "reply, mention", "--interval", "10", "--json"]);
    const alert = JSON.parse(made.out);
    assert.deepEqual(state.requests.at(-1).body, {
      account_ids: [demo.id],
      events: ["reply", "mention"],
      interval_minutes: 10,
    });
    const seen = [];
    let after = [];
    for (let n = 0; n < 2; n += 1) {
      const { out } = await cli(["events", "--wait", "--alert", alert.id, "--json", ...after]);
      const page = JSON.parse(out);
      seen.push(...page.events.map(({ text }) => text));
      after = ["--after", page.last_event_id];
    }
    assert.deepEqual(seen, ["Sample reply 1", "Sample reply 2"]);
    const none = await cli(["events", "--wait", "--timeout", "0", ...after]);
    assert.equal(none.code, 5);
    const followed = await cli(["events", "--follow", "--json"], { until: ({ out }) => out.split("\n").length > 2 });
    assert.deepEqual(followed.out.trim().split("\n").slice(0, 2).map((line) => JSON.parse(line).text), seen);
    assert.equal((await cli(["alerts", "delete", alert.id])).code, 0);
  });
});
