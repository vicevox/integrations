import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { world } from "./cli.mjs";

/** The routes of the sign-in. Each renewal gives the next pair of tokens. */
function oauth() {
  const seen = { tokens: [], revoked: [], registered: null };
  const routes = {
    "GET /.well-known/oauth-authorization-server": ({ headers }) => {
      const issuer = `http://${headers.host}`;
      return [
        200,
        {
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/oauth/token`,
          registration_endpoint: `${issuer}/oauth/register`,
          revocation_endpoint: `${issuer}/oauth/revoke`,
        },
      ];
    },
    "POST /oauth/register": ({ body }) => {
      seen.registered = body;
      return [201, { client_id: "client-1" }];
    },
    "POST /oauth/token": ({ body }, state) => {
      const fields = Object.fromEntries(new URLSearchParams(body));
      seen.tokens.push(fields);
      const n = seen.tokens.length;
      state.keys.add(`btk1_access_${n}`);
      return [200, { access_token: `btk1_access_${n}`, refresh_token: `btr1_${n}`, expires_in: 3600 }];
    },
    "POST /oauth/revoke": ({ body }) => {
      seen.revoked.push(Object.fromEntries(new URLSearchParams(body)));
      return [200];
    },
  };
  return { seen, routes };
}

/** Runs `login` and opens the address as the person's browser does. */
async function signIn(cli, answer) {
  let opened;
  const result = await cli(["login", "--no-browser"], {
    until: ({ err }) => {
      const url = err.match(/https?:\/\/\S+(?=\n)/)?.[0];
      if (url && !opened) opened = answer(new URL(url));
      return false;
    },
  });
  return { ...result, page: await opened };
}

describe("vicevox login", { concurrency: true }, () => {
  it("signs in with PKCE, renews the token and signs out", async (t) => {
    const { seen, routes } = oauth();
    const { cli, credentials, origin } = await world(t, { key: null, routes });
    let asked;
    const { code, err, page } = await signIn(cli, async (url) => {
      asked = Object.fromEntries(url.searchParams);
      const back = new URL(asked.redirect_uri);
      const wrong = await fetch(`${back}?code=stolen&state=other`);
      assert.equal(wrong.status, 404);
      back.search = new URLSearchParams({ code: "code-1", state: asked.state, iss: origin });
      return (await fetch(back)).text();
    });
    assert.equal(code, 0, err);
    assert.match(page, /You are signed in/);
    assert.equal(seen.registered.token_endpoint_auth_method, "none");
    const [exchange] = seen.tokens;
    assert.equal(exchange.code, "code-1");
    assert.equal(createHash("sha256").update(exchange.code_verifier).digest("base64url"), asked.code_challenge);

    assert.equal((await cli(["accounts"])).code, 0);
    assert.equal(seen.tokens.length, 1);
    const saved = JSON.parse(await readFile(credentials, "utf8"));
    await writeFile(credentials, JSON.stringify({ ...saved, expires_at: new Date().toISOString() }));
    assert.equal((await cli(["accounts"])).code, 0);
    assert.deepEqual(seen.tokens[1], { grant_type: "refresh_token", refresh_token: "btr1_1", client_id: "client-1" });
    assert.equal(JSON.parse(await readFile(credentials, "utf8")).refresh_token, "btr1_2");

    assert.equal((await cli(["logout"])).code, 0);
    assert.deepEqual(seen.revoked, [{ token: "btr1_2", client_id: "client-1" }]);
    assert.equal((await cli(["accounts"])).code, 3);
  });

  it("stops when the person says no, or an answer names another server", async (t) => {
    const answers = [{ error: "access_denied" }, { code: "code-1", iss: "https://example.com" }];
    await Promise.all(
      answers.map(async (answer) => {
        const { seen, routes } = oauth();
        const { cli } = await world(t, { key: null, routes });
        const { code } = await signIn(cli, async (url) => {
          const back = new URL(url.searchParams.get("redirect_uri"));
          back.search = new URLSearchParams({ ...answer, state: url.searchParams.get("state") });
          return (await fetch(back)).text();
        });
        assert.equal(code, 3);
        assert.equal(seen.tokens.length, 0);
      }),
    );
  });

  it("stops when nobody signs in", async (t) => {
    const { cli } = await world(t, { key: null, routes: oauth().routes });
    const { code, err } = await cli(["login", "--no-browser", "--timeout", "1"]);
    assert.equal(code, 5);
    assert.match(err, /--with-key/);
  });
});
