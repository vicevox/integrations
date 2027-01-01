/** The client of the ViceVox REST API: the key, safe retries and refusals as errors. */
import { setTimeout as sleep } from "node:timers/promises";
import { CliError, type Problem, refusal } from "./errors.js";

export type Method = "GET" | "POST" | "DELETE";

export interface ApiRequest {
  readonly query?: Readonly<Record<string, string | number | undefined>>;
  readonly body?: unknown;
  /** Makes a POST safe to send again, so a lost answer is retried. */
  readonly idempotencyKey?: string;
  /** How long the server may hold the request, in seconds. */
  readonly hold?: number;
}

/** Gives the key of the next request, or `null` for a public route. */
export type KeySource = () => Promise<string | null>;

const ATTEMPTS = 4;
/** A longer `Retry-After` is a limit of the day or the account: the user must know about it. */
const LONGEST_PAUSE = 30;
const ANSWER_WITHIN = 30;
const PASSING = new Set([429, 502, 503, 504]);

export class Api {
  constructor(
    readonly origin: string,
    private readonly key: KeySource,
    private readonly userAgent: string,
  ) {}

  /** The same client with another key. */
  as(key: string): Api {
    return new Api(this.origin, async () => key, this.userAgent);
  }

  async send<T>(method: Method, path: string, request: ApiRequest = {}): Promise<T> {
    const url = new URL(path, this.origin);
    for (const [name, value] of Object.entries(request.query ?? {})) {
      if (value !== undefined) url.searchParams.set(name, String(value));
    }
    const key = await this.key();
    const init: RequestInit = {
      method,
      headers: {
        accept: "application/json",
        "user-agent": this.userAgent,
        ...(key === null ? {} : { authorization: `Bearer ${key}` }),
        ...(request.body === undefined ? {} : { "content-type": "application/json" }),
        ...(request.idempotencyKey === undefined
          ? {}
          : { "idempotency-key": request.idempotencyKey }),
      },
      ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
    };
    const repeatable = method !== "POST" || request.idempotencyKey !== undefined;

    for (let attempt = 1; ; attempt += 1) {
      const last = !repeatable || attempt === ATTEMPTS;
      const backoff = 2 ** (attempt - 1);
      let response: Response;
      let text: string;
      try {
        const within = ((request.hold ?? 0) + ANSWER_WITHIN) * 1000;
        response = await fetch(url, { ...init, signal: AbortSignal.timeout(within) });
        text = await response.text();
      } catch (error) {
        if (last) throw unreachable(url, error);
        await sleep(backoff * 1000);
        continue;
      }
      if (response.ok) return parse<T>(text, url);
      const pause = Number(response.headers.get("retry-after") ?? backoff);
      if (last || !PASSING.has(response.status) || !(pause <= LONGEST_PAUSE)) {
        throw refusal(problemOf(response, text));
      }
      await sleep(pause * 1000);
    }
  }
}

function parse<T>(text: string, url: URL): T {
  if (text === "") return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new CliError(`${url.origin} did not answer with JSON`, {
      next: "Is a proxy or a sign-in page of the network between?",
    });
  }
}

function problemOf(response: Response, text: string): Problem {
  let body: Partial<Problem> & { message?: unknown } = {};
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === "object" && value !== null) body = value;
  } catch {
    // The status line says enough.
  }
  const title = body.title ?? `HTTP ${response.status}`;
  const detail = body.detail ?? (typeof body.message === "string" ? body.message : title);
  return { ...body, status: response.status, title, detail };
}

export function unreachable(url: URL, error: unknown): CliError {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  const reason = cause instanceof Error ? cause.message : String(cause);
  const { HTTPS_PROXY, https_proxy, NODE_USE_ENV_PROXY } = process.env;
  const proxied = (HTTPS_PROXY || https_proxy) && !NODE_USE_ENV_PROXY;
  return new CliError(`${url.host} does not answer: ${reason}`, {
    next: proxied
      ? "This network has a proxy. Node uses it with: export NODE_USE_ENV_PROXY=1"
      : "Check the network, then run the command again",
  });
}
