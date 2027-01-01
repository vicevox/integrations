/**
 * The sign-in in a browser: OAuth 2.1 with PKCE and a redirect to a port of this computer
 * (RFC 8252). The access token is an API key that works for an hour.
 */
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { unreachable } from "./api.js";
import type { OAuthCredential } from "./credentials.js";
import { CliError, EXIT } from "./errors.js";

/** What the commands need, and nothing of the organization. */
const SCOPES = [
  "integrations_manage",
  "content_read",
  "content_write",
  "content_publish",
  "inbox_read",
  "inbox_respond",
];

interface Metadata {
  readonly issuer: string;
  readonly authorization_endpoint: string;
  readonly token_endpoint: string;
  readonly registration_endpoint: string;
  readonly revocation_endpoint: string;
}

interface Tokens {
  readonly access_token: string;
  readonly refresh_token: string;
  readonly expires_in: number;
}

async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
    text = await response.text();
  } catch (error) {
    throw unreachable(new URL(url), error);
  }
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    // An empty answer of the revocation, or a page of a proxy: `ok` decides.
  }
  if (response.ok) return body as T;
  const { error_description } = (body ?? {}) as { error_description?: string };
  throw new CliError(error_description ?? `${new URL(url).host} answered ${response.status}`, {
    exit: EXIT.signIn,
    next: "Run: vicevox login",
  });
}

const metadataOf = (origin: string): Promise<Metadata> =>
  call(new URL("/.well-known/oauth-authorization-server", origin).href);

const form = (fields: Record<string, string>): RequestInit => ({
  method: "POST",
  body: new URLSearchParams(fields),
});

const credentialOf = (client_id: string, tokens: Tokens): OAuthCredential => ({
  kind: "oauth",
  client_id,
  access_token: tokens.access_token,
  refresh_token: tokens.refresh_token,
  expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
});

function openBrowser(url: string): void {
  const [command, ...args] =
    process.platform === "darwin"
      ? ["open", url]
      : process.platform === "win32"
        ? ["rundll32", "url.dll,FileProtocolHandler", url]
        : ["xdg-open", url];
  const child = spawn(command, args, { stdio: "ignore", detached: true });
  // The address is on the screen too, for a computer with no browser.
  child.on("error", () => {});
  child.unref();
}

function answerPage(response: ServerResponse, status: number, text: string): void {
  response.writeHead(status, { "content-type": "text/html; charset=utf-8", connection: "close" });
  response.end(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>ViceVox</title><body style="font:1.125rem/1.5 system-ui;margin:4rem auto;max-width:32rem;padding:0 1rem"><p>${text}</p></body></html>`,
  );
}

export interface SignIn {
  readonly origin: string;
  /** How long the person has, in seconds. */
  readonly timeout: number;
  readonly open: boolean;
  /** Shows the address that the person opens. */
  readonly show: (url: string) => void;
}

export async function signIn({ origin, timeout, open, show }: SignIn): Promise<OAuthCredential> {
  const metadata = await metadataOf(origin);
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(16).toString("base64url");
  const code = Promise.withResolvers<string>();
  // The wait below reads the promise. An answer that comes before it is no unhandled rejection.
  code.promise.catch(() => {});

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const answer = url.searchParams;
    if (url.pathname !== "/callback" || answer.get("state") !== state) {
      answerPage(response, 404, "This page is only for the sign-in of the vicevox command.");
      return;
    }
    const issuer = answer.get("iss");
    const granted = answer.get("code");
    if (granted === null || (issuer !== null && issuer !== metadata.issuer)) {
      answerPage(response, 400, "ViceVox gave no access. Run vicevox login again.");
      code.reject(
        new CliError(answer.get("error_description") ?? "The person did not allow the access", {
          exit: EXIT.signIn,
          next: "Run: vicevox login",
        }),
      );
      return;
    }
    answerPage(response, 200, "You are signed in to ViceVox. Close this tab and go back to the terminal.");
    code.resolve(granted);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const redirect = `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`;

  const timer = setTimeout(() => {
    code.reject(
      new CliError(`Nobody signed in within ${timeout} seconds`, {
        exit: EXIT.timeout,
        next: "Run `vicevox login` again, or save an API key: vicevox login --with-key < key.txt",
      }),
    );
  }, timeout * 1000);
  try {
    const { client_id } = await call<{ client_id: string }>(metadata.registration_endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "ViceVox CLI",
        client_uri: "https://vicevox.com/docs/cli",
        redirect_uris: [redirect],
        token_endpoint_auth_method: "none",
      }),
    });
    const page = new URL(metadata.authorization_endpoint);
    page.search = new URLSearchParams({
      response_type: "code",
      client_id,
      redirect_uri: redirect,
      scope: SCOPES.join(" "),
      state,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    }).toString();
    show(page.href);
    if (open) openBrowser(page.href);
    const tokens = await call<Tokens>(
      metadata.token_endpoint,
      form({
        grant_type: "authorization_code",
        code: await code.promise,
        redirect_uri: redirect,
        client_id,
        code_verifier: verifier,
      }),
    );
    return credentialOf(client_id, tokens);
  } finally {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections();
  }
}

export async function refresh(
  origin: string,
  { client_id, refresh_token }: OAuthCredential,
): Promise<OAuthCredential> {
  const { token_endpoint } = await metadataOf(origin);
  const fields = { grant_type: "refresh_token", refresh_token, client_id };
  return credentialOf(client_id, await call<Tokens>(token_endpoint, form(fields)));
}

export async function revoke(origin: string, credential: OAuthCredential): Promise<void> {
  const { revocation_endpoint } = await metadataOf(origin);
  const { client_id, refresh_token } = credential;
  await call(revocation_endpoint, form({ token: refresh_token, client_id }));
}
