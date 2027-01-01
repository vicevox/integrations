/** A stand-in for the ViceVox API: enough state to run each command of the guide. */
import { createServer } from "node:http";
import { text } from "node:stream/consumers";

export const KEY = "btk1_test";
const WORKSPACE = "0199d6a4-6f1e-7c1a-9b1e-000000000002";
const id = (n) => `0199d6a4-6f1e-7c1a-9b1e-${String(n).padStart(12, "0")}`;

export const demo = {
  id: id(1),
  workspace_id: WORKSPACE,
  platform: "sandbox",
  handle: "demo",
  label: null,
  status: "active",
  status_reason: null,
};
export const acme = { ...demo, id: id(3), platform: "x", handle: "acme", label: "Brand main" };

/** Starts a server. `routes` come before the usual ones: `"METHOD /path": (request) => [status, body]`. */
export async function startApi({ accounts = [demo], routes = {} } = {}) {
  const state = { accounts: [...accounts], alerts: [], requests: [], keys: new Set([KEY]), sandboxes: 0 };
  const actionOf = (more) => ({
    id: id(100),
    account_id: demo.id,
    type: "post",
    status: "succeeded",
    result: null,
    error: null,
    challenge: null,
    ...more,
  });
  const usual = {
    "POST /v1/sandbox": () => {
      state.sandboxes += 1;
      const api_key = `btk1_sandbox_${state.sandboxes}`;
      state.keys.add(api_key);
      const expires_at = new Date(Date.now() + 7 * 86_400_000).toISOString();
      const claim_url = "https://vicevox.com/auth/register#token=claim";
      return [201, { api_key, workspace_id: WORKSPACE, platforms: ["sandbox"], claim_url, expires_at }];
    },
    "GET /v1/agency/workspaces": () => [200, [{ id: WORKSPACE, name: "Acme", slug: "acme" }]],
    "GET /v1/workspaces/:id/accounts": ({ query }) => {
      const platform = query.get("platform");
      const found = state.accounts.filter((it) => platform === null || it.platform === platform);
      return [200, { accounts: found, next_cursor: null }];
    },
    "POST /v1/workspaces/:id/accounts": ({ body }) => {
      const signedIn = body.connect.method === "password";
      const account = {
        ...demo,
        id: id(10 + state.accounts.length),
        platform: body.platform,
        handle: body.connect.username ?? null,
        label: body.label ?? null,
        status: signedIn ? "active" : "connecting",
      };
      state.accounts.push(account);
      const action = actionOf({ type: "connect", status: signedIn ? "succeeded" : "queued" });
      const link = signedIn ? {} : { sign_in_url: "https://vicevox.com/connect/bts_link" };
      return [201, { account, action, ...link }];
    },
    "GET /v1/accounts/:id": ({ path }) => {
      const account = state.accounts.find((it) => path.endsWith(it.id));
      return account ? [200, account] : [404, { title: "Not found", detail: "No such account" }];
    },
    "POST /v1/accounts/:id/connect": () => [
      202,
      { ...actionOf({ type: "connect", status: "queued" }), sign_in_url: "https://vicevox.com/connect/bts_link" },
    ],
    "POST /v1/accounts/:id/actions": ({ body }) => {
      if (body.validate) return [200, { valid: true }];
      const { type, wait, ...params } = body;
      const reads = /^(read|search|list)/.test(type);
      const result = reads
        ? { type: "posts", items: [], next_cursor: null }
        : { type: "created", id: "p2", url: "https://vicevox.com/sandbox/demo/p2" };
      return [200, actionOf({ type, params, result })];
    },
    "GET /v1/actions/:id": () => [200, actionOf({ result: { type: "done" } })],
    "POST /v1/actions/:id/answer": () => [200, actionOf({ status: "queued" })],
    "GET /v1/workspaces/:id/alerts": () => [200, { alerts: state.alerts }],
    "POST /v1/workspaces/:id/alerts": ({ body }) => {
      const alert = {
        id: id(200),
        account_ids: body.account_ids,
        events: body.events ?? ["search_post"],
        search: body.search ?? null,
        interval_minutes: body.interval_minutes ?? 30,
        status: "active",
        pause_reason: null,
      };
      state.alerts.push(alert);
      return [201, alert];
    },
    "DELETE /v1/alerts/:id": () => [204],
    "GET /v1/alerts/:id/events": ({ query }) => [200, pageAfter(query)],
    "GET /v1/workspaces/:id/alert-events": ({ query }) => [200, pageAfter(query)],
  };
  /** Two events: the one after `after`, else the first. */
  function pageAfter(query) {
    const events = [1, 2].map((n) => ({
      id: id(300 + n),
      platform: "sandbox",
      kind: "reply",
      actor: "lena_sample",
      text: `Sample reply ${n}`,
      url: `https://vicevox.com/sandbox/lena_sample/s${n}`,
      created_at: "2027-01-01T10:00:00Z",
    }));
    const after = query.get("after");
    const start = events.findIndex((event) => event.id === after) + 1;
    const found = events.slice(start, start + 1);
    return { events: found, next_cursor: null, last_event_id: found[0]?.id ?? after };
  }

  const open = new Set(["POST /v1/sandbox"]);
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    const raw = await text(request);
    const json = request.headers["content-type"] === "application/json";
    const seen = {
      method: request.method,
      path: url.pathname,
      query: url.searchParams,
      headers: request.headers,
      body: json ? JSON.parse(raw) : raw,
    };
    state.requests.push(seen);
    const general = url.pathname.replace(/(?<=\/(?:workspaces|accounts|actions|alerts)\/)[0-9a-f-]{36}/g, ":id");
    const route = [`${request.method} ${url.pathname}`, `${request.method} ${general}`];
    const handler = route.map((it) => routes[it] ?? usual[it]).find(Boolean);
    const key = request.headers.authorization?.replace("Bearer ", "");
    const isPublic = !url.pathname.startsWith("/v1/") || open.has(route[0]);
    let answer;
    if (!isPublic && !state.keys.has(key)) {
      answer = [401, { status: 401, title: "Unauthorized", detail: "Wrong key", code: "invalid_api_key" }];
    } else {
      answer = handler ? await handler(seen, state) : [404, { title: "Not found", detail: `No ${route[1]}` }];
    }
    const [status, body, headers = {}] = answer;
    response.writeHead(status, { "content-type": "application/json", ...headers });
    response.end(body === undefined ? "" : JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const close = () => {
    server.closeAllConnections();
    server.close();
  };
  return { origin, state, close, actionOf };
}
