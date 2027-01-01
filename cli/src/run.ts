/** What each command does. */
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { text as textOf } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import {
  type Account,
  accountsOf,
  nameOf,
  oneAccount,
  oneWorkspace,
  workspacesOf,
} from "./accounts.js";
import { type Action, describe, follow, followPerson, holdUntil, secondsLeft } from "./actions.js";
import { type Api } from "./api.js";
import { type CommandName, NUMBER_PARAMS, TEXT_PARAMS, WAIT } from "./commands.js";
import {
  type Credential,
  credentialsPath,
  deleteCredential,
  type SandboxCredential,
  writeCredential,
} from "./credentials.js";
import { CliError, EXIT, type ExitCode, usageError } from "./errors.js";
import { mediaId } from "./media.js";
import { revoke, signIn } from "./oauth.js";
import { findSession, ORIGIN, publicApi, requireSession, type Session } from "./session.js";

type Values = Readonly<Record<string, string | boolean | readonly (string | boolean)[] | undefined>>;

export interface Call {
  readonly values: Values;
  readonly words: readonly string[];
  readonly userAgent: string;
}

/** What a command answers: `json` for `--json`, `text` for a person. */
export interface Answer {
  readonly json: unknown;
  readonly text: string;
  readonly exit?: ExitCode;
}

type Handler = (call: Call) => Promise<Answer>;

const note = (line: string): void => {
  process.stderr.write(`${line}\n`);
};

// ---- Reading the command -----------------------------------------------------------------------

const string = (values: Values, name: string): string | undefined => {
  const value = values[name];
  return typeof value === "string" ? value : undefined;
};

const strings = (values: Values, name: string): readonly string[] => {
  const value = values[name];
  return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
};

function whole(values: Values, name: string): number | undefined {
  const value = string(values, name);
  if (value === undefined) return undefined;
  if (/^\d{1,9}$/.test(value)) return Number(value);
  throw usageError(`--${name} takes a whole number, not ${value}`);
}

const endOf = (values: Values, seconds: number): number =>
  Date.now() + (whole(values, "timeout") ?? seconds) * 1000;

/** The words of the command, with the name of each one that is missing. */
function take(words: readonly string[], ...names: readonly string[]): string[] {
  const missing = names[words.length];
  if (missing !== undefined) throw usageError(`The ${missing} is missing`);
  if (words.length > names.length) {
    throw usageError(`There is a word too many: ${words[names.length]}`, "Put a text with spaces in quotes");
  }
  return [...words];
}

const stdin = async (): Promise<string> => (await textOf(process.stdin)).trim();

// ---- Sign-in -----------------------------------------------------------------------------------

const claimText = ({ claim_url, expires_at }: SandboxCredential): string =>
  `Give the person this link. They sign up with it and keep the sandbox, else it is deleted at ${expires_at}:\n${claim_url}`;

const isOpen = ({ expires_at }: SandboxCredential): boolean => Date.parse(expires_at) > Date.now();

const isSignedOut = (error: unknown): boolean =>
  error instanceof CliError && error.exit === EXIT.signIn;

const sandboxAccounts = async (api: Api, workspace: string): Promise<readonly Account[]> => {
  const query = { platform: "sandbox" };
  const path = `/v1/workspaces/${workspace}/accounts`;
  return (await api.send<{ accounts: readonly Account[] }>("GET", path, { query })).accounts;
};

async function newSandbox(userAgent: string): Promise<Session> {
  const made = await publicApi(userAgent).send<Omit<SandboxCredential, "kind">>("POST", "/v1/sandbox");
  const { api_key, workspace_id, claim_url, expires_at } = made;
  await writeCredential({ kind: "sandbox", api_key, workspace_id, claim_url, expires_at });
  return requireSession(userAgent);
}

const sandbox: Handler = async ({ values, words, userAgent }) => {
  take(words);
  const target = async ({ api, credential }: Session) => {
    const workspace =
      credential.kind === "sandbox"
        ? credential.workspace_id
        : (await oneWorkspace(api, string(values, "workspace"))).id;
    return { workspace, accounts: await sandboxAccounts(api, workspace) };
  };
  let session = (await findSession(userAgent)) ?? (await newSandbox(userAgent));
  let place: Awaited<ReturnType<typeof target>>;
  try {
    place = await target(session);
  } catch (error) {
    // Nobody claimed the saved sandbox, so it is gone.
    if (session.credential.kind !== "sandbox" || !isSignedOut(error)) throw error;
    session = await newSandbox(userAgent);
    place = await target(session);
  }
  const { workspace, accounts } = place;
  const account =
    accounts.find(({ status }) => status === "active") ??
    (
      await session.api.send<{ account: Account }>("POST", `/v1/workspaces/${workspace}/accounts`, {
        idempotencyKey: randomUUID(),
        body: {
          platform: "sandbox",
          connect: { method: "password", username: "demo", password: "any" },
        },
      })
    ).account;
  const { credential } = session;
  const claim = credential.kind === "sandbox" && isOpen(credential) ? credential : null;
  const lines = [
    `The account ${nameOf(account)} is ready. It has sample people and posts, and it is on no real site.`,
    `Try it: vicevox post "Hello from the sandbox" --account ${nameOf(account)}`,
  ];
  return {
    json: {
      account,
      workspace_id: workspace,
      claim_url: claim?.claim_url ?? null,
      expires_at: claim?.expires_at ?? null,
    },
    text: [...lines, ...(claim ? [claimText(claim)] : [])].join("\n"),
  };
};

/** Asks for the key without showing it, or reads it from a pipe. */
async function readKey(): Promise<string> {
  if (!process.stdin.isTTY) return stdin();
  process.stderr.write("API key: ");
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const lines = createInterface({ input: process.stdin, output: silent, terminal: true });
  try {
    return (await lines.question("")).trim();
  } finally {
    lines.close();
    process.stderr.write("\n");
  }
}

const login: Handler = async ({ values, words, userAgent }) => {
  take(words);
  const before = (await findSession(userAgent))?.credential;
  let credential: Credential;
  if (values["with-key"] === true) {
    const api_key = await readKey();
    if (!/^btk1_\S+$/.test(api_key)) {
      throw usageError("That is no ViceVox API key: a key starts with btk1_", "The person makes one under Developers in ViceVox");
    }
    credential = { kind: "key", api_key };
  } else {
    credential = await signIn({
      origin: ORIGIN,
      timeout: whole(values, "timeout") ?? WAIT.login,
      open: values["no-browser"] !== true,
      show: (url) => note(`Open this address and allow the access:\n${url}`),
    });
  }
  const key = credential.kind === "key" ? credential.api_key : credential.access_token;
  const workspaces = await workspacesOf(publicApi(userAgent).as(key));
  await writeCredential(credential);
  if (before?.kind === "sandbox" && isOpen(before)) note(claimText(before));
  if (process.env.VICEVOX_API_KEY) note("VICEVOX_API_KEY is set and comes before this sign-in.");
  const names = workspaces.map(({ name }) => name);
  return {
    json: { signed_in: true, saved_in: credentialsPath(), workspaces },
    text: `Signed in. Workspaces: ${names.join(", ") || "none"}.\nNext: vicevox check`,
  };
};

const logout: Handler = async ({ words, userAgent }) => {
  take(words);
  const session = await findSession(userAgent);
  if (session?.fromEnvironment) {
    throw usageError("The key is in VICEVOX_API_KEY, so there is nothing to remove", "Run: unset VICEVOX_API_KEY");
  }
  const credential = session?.credential;
  await deleteCredential();
  if (credential?.kind === "oauth") {
    await revoke(ORIGIN, credential).catch((error: Error) => {
      note(`The access is still in ViceVox under Settings, Connected apps: ${error.message}`);
    });
  }
  if (credential?.kind === "sandbox" && isOpen(credential)) note(claimText(credential));
  return { json: { signed_in: false }, text: session ? "Signed out." : "You were not signed in." };
};

// ---- What is there -----------------------------------------------------------------------------

interface Step {
  readonly ok: boolean;
  readonly detail: string;
  /** What fixes it, when it is not ok. */
  readonly next: string | null;
}

const KIND_NAMES: Readonly<Record<Credential["kind"], string>> = {
  key: "with an API key",
  sandbox: "with a sandbox key, which works on sandbox accounts only",
  oauth: "through the browser",
};

/** Asks ViceVox to check a read without running it: the plan, the usage and the limits of the key. */
async function planStep(api: Api, account: Account): Promise<Step> {
  try {
    await api.send("POST", `/v1/accounts/${account.id}/actions`, {
      body: { type: "read_profile", validate: true },
    });
    return { ok: true, detail: "the plan runs actions on real accounts", next: null };
  } catch (error) {
    if (!(error instanceof CliError) || error.problem === undefined) throw error;
    return { ok: false, detail: error.message, next: error.next ?? null };
  }
}

const check: Handler = async ({ values, words, userAgent }) => {
  take(words);
  const session = await findSession(userAgent);
  const steps: Step[] = [];
  const answer = (exit: ExitCode, accounts: readonly Account[] = []): Answer => ({
    json: { ready: exit === EXIT.ok, steps, accounts },
    text: [
      ...steps.flatMap(({ ok, detail, next }) => [
        `${ok ? "ok     " : "missing"}  ${detail}`,
        ...(next === null ? [] : [`         ${next}`]),
      ]),
      "",
      exit === EXIT.ok ? 'Ready. Try: vicevox post "Hello" --validate' : "Not ready.",
    ].join("\n"),
    exit,
  });

  if (session === null) {
    const next = "vicevox login, or with no account: vicevox sandbox";
    steps.push({ ok: false, detail: "you are not signed in", next });
    return answer(EXIT.signIn);
  }
  const { api, credential } = session;
  let accounts: readonly Account[];
  try {
    accounts = await accountsOf(api, await workspacesOf(api, string(values, "workspace")));
  } catch (error) {
    if (!isSignedOut(error)) throw error;
    const next = credential.kind === "sandbox" ? "vicevox sandbox makes a new one" : "vicevox login";
    steps.push({ ok: false, detail: "ViceVox does not accept the key any more", next });
    return answer(EXIT.signIn);
  }
  steps.push({ ok: true, detail: `signed in ${KIND_NAMES[credential.kind]}`, next: null });
  const active = accounts.filter(({ status }) => status === "active");
  for (const account of accounts) {
    const ok = account.status === "active";
    const detail = `${nameOf(account)} is ${account.status}`;
    const next = ok ? null : `vicevox connect --account ${account.id} prints a link for its owner`;
    steps.push({ ok, detail, next });
  }
  if (accounts.length === 0) {
    const next = "vicevox sandbox, or vicevox connect <platform>";
    steps.push({ ok: false, detail: "there is no account", next });
  }
  const real = active.find(({ platform }) => platform !== "sandbox");
  const plan = real ? await planStep(api, real) : null;
  if (plan) steps.push(plan);
  const claim = credential.kind === "sandbox" && isOpen(credential) ? credential : null;
  if (claim) note(claimText(claim));
  return answer(active.length > 0 && plan?.ok !== false ? EXIT.ok : EXIT.person, accounts);
};

const accounts: Handler = async ({ values, words, userAgent }) => {
  take(words);
  const { api } = await requireSession(userAgent);
  const list = await accountsOf(api, await workspacesOf(api, string(values, "workspace")));
  const width = Math.max(0, ...list.map((account) => nameOf(account).length));
  const rows = list.map((it) => `${nameOf(it).padEnd(width)}  ${it.id}  ${it.status}`);
  return {
    json: { accounts: list },
    text: rows.join("\n") || "There is no account. Add one: vicevox connect <platform>",
  };
};

const connect: Handler = async ({ values, words, userAgent }) => {
  const end = endOf(values, WAIT.connect);
  const again = string(values, "account");
  const { api } = await requireSession(userAgent);
  const live = { method: "live" };
  const idempotencyKey = randomUUID();
  let account: Account;
  let action: Action;
  let link: string | null | undefined;
  if (again === undefined) {
    const [platform] = take(words, "platform");
    if (platform === "sandbox") throw usageError("A sandbox account needs no sign-in", "Run: vicevox sandbox");
    const { id } = await oneWorkspace(api, string(values, "workspace"));
    const made = await api.send<{ account: Account; action: Action; sign_in_url?: string | null }>(
      "POST",
      `/v1/workspaces/${id}/accounts`,
      {
        idempotencyKey,
        body: {
          platform,
          label: string(values, "label"),
          instance: string(values, "instance"),
          connect: live,
        },
      },
    );
    ({ account, action, sign_in_url: link } = made);
  } else {
    take(words);
    account = await oneAccount(api, again, string(values, "workspace"));
    const started = await api.send<Action & { sign_in_url?: string | null }>(
      "POST",
      `/v1/accounts/${account.id}/connect`,
      { idempotencyKey, body: { connect: live } },
    );
    const { sign_in_url, ...rest } = started;
    action = rest;
    link = sign_in_url;
  }
  if (!link) throw new CliError("ViceVox gave no link: the key may not open a live browser", { exit: EXIT.person });
  const invitation = `The owner of the ${account.platform} account opens this link and signs in, within 30 minutes:\n${link}`;
  if (values.wait !== true) {
    return {
      json: { account, action, sign_in_url: link },
      text: `${invitation}\nThen run: vicevox accounts`,
    };
  }
  note(invitation);
  action = await followPerson(api, action, end);
  account = await api.send<Account>("GET", `/v1/accounts/${account.id}`);
  const json = { account, action, sign_in_url: link };
  if (account.status === "active") return { json, text: `${nameOf(account)} is signed in.` };
  if (action.status === "needs_input") {
    return { json, text: "Nobody signed in yet. The link still works.", exit: EXIT.timeout };
  }
  return { json, ...describe(action) };
};

// ---- Actions -----------------------------------------------------------------------------------

async function parametersOf(source: string | undefined): Promise<Record<string, unknown>> {
  if (source === undefined) return {};
  const text = source === "-" ? await stdin() : source;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw usageError(
      `The parameters are no JSON: ${error instanceof Error ? error.message : String(error)}`,
      "Send them through stdin, where the shell changes nothing: vicevox run <type> - < parameters.json",
    );
  }
  if (typeof value === "object" && value !== null && !Array.isArray(value)) return { ...value };
  throw usageError("The parameters are one JSON object, with the names of https://vicevox.com/docs/actions.md");
}

async function act(call: Call, type: string, json: Record<string, unknown>): Promise<Answer> {
  const { values, userAgent } = call;
  const end = endOf(values, WAIT.action);
  const { api } = await requireSession(userAgent);
  const account = await oneAccount(api, string(values, "account"), string(values, "workspace"));

  const body: Record<string, unknown> = { ...json };
  for (const name of TEXT_PARAMS) body[name] = string(values, name) ?? body[name];
  for (const name of NUMBER_PARAMS) body[name] = whole(values, name) ?? body[name];
  body.type = type;
  if (values.validate === true) body.validate = true;
  if (values["allow-duplicate"] === true) body.allow_duplicate = true;

  const files = strings(values, "media");
  const alts = strings(values, "alt");
  if (alts.length > files.length) throw usageError("There are more --alt than --media");
  if (files.length > 0) {
    const media: unknown[] = [];
    for (const [index, file] of files.entries()) {
      const id = await mediaId(api, account.workspace_id, file, end);
      const alt = alts[index];
      media.push(alt ? { id, alt } : id);
    }
    body.media = media;
  }
  const waits = values["no-wait"] !== true && body.run_at === undefined;
  const hold = waits ? holdUntil(end) : 0;
  if (waits) body.wait = hold;

  const answer = await api.send<Action | { readonly valid: true }>(
    "POST",
    `/v1/accounts/${account.id}/actions`,
    { body, hold, idempotencyKey: string(values, "idempotency-key") ?? randomUUID() },
  );
  if ("valid" in answer) {
    return { json: answer, text: `The ${type} on ${nameOf(account)} is valid. Nothing was sent.` };
  }
  const action = waits ? await follow(api, answer, end) : answer;
  const { text, exit } = describe(action);
  return { json: action, text, exit: !waits && exit === EXIT.timeout ? EXIT.ok : exit };
}

const post: Handler = async (call) => {
  const [text = ""] = call.words.length === 0 && call.values.media ? [] : take(call.words, "text");
  const written = text === "-" ? await stdin() : text;
  return act(call, "post", written === "" ? {} : { text: written });
};

const run: Handler = async (call) => {
  const [type = "", source] = take(call.words, "type", ...(call.words.length > 1 ? ["json"] : []));
  return act(call, type, await parametersOf(source));
};

const action: Handler = async ({ values, words, userAgent }) => {
  const [id] = take(words, "action id");
  const end = endOf(values, WAIT.action);
  const { api } = await requireSession(userAgent);
  const read = await follow(api, await api.send<Action>("GET", `/v1/actions/${id}`), end);
  return { json: read, ...describe(read) };
};

const answer: Handler = async ({ values, words, userAgent }) => {
  const [id, reply] = take(words, "action id", "answer");
  const end = endOf(values, WAIT.action);
  const { api } = await requireSession(userAgent);
  const path = `/v1/actions/${id}`;
  await api.send("POST", `${path}/answer`, { body: { answer: reply } });
  const read = await follow(api, await api.send<Action>("GET", path), end);
  return { json: read, ...describe(read) };
};

// ---- Alerts and events ---------------------------------------------------------------------------

interface Alert {
  readonly id: string;
  readonly account_ids: readonly string[];
  readonly events: readonly string[];
  readonly search: string | null;
  readonly interval_minutes: number;
  readonly status: string;
  readonly pause_reason: string | null;
}

const alertText = ({ id, events, search, interval_minutes, status, pause_reason }: Alert): string =>
  `${id}  ${status}${pause_reason ? ` (${pause_reason})` : ""}  every ${interval_minutes} min  ${search ? `search: ${search}` : events.join(",")}`;

const alertsOf = async (api: Api, workspace: string): Promise<readonly Alert[]> =>
  (await api.send<{ alerts: readonly Alert[] }>("GET", `/v1/workspaces/${workspace}/alerts`)).alerts;

const list = (value: string | undefined): string[] | undefined =>
  value
    ?.split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");

const alerts: Handler = async ({ values, words, userAgent }) => {
  const workspace = string(values, "workspace");
  const [verb = "list", ...rest] = words;
  if (verb === "create") {
    take(rest);
    const events = list(string(values, "events"));
    const search = string(values, "search");
    if (events === undefined && search === undefined) {
      throw usageError("Say what to watch, with --events or --search", "vicevox alerts create --events reply,mention");
    }
    const { api } = await requireSession(userAgent);
    const names = strings(values, "account");
    const watched = await Promise.all(
      (names.length > 0 ? names : [undefined]).map((name) => oneAccount(api, name, workspace)),
    );
    const [first] = watched;
    if (watched.some((account) => account.workspace_id !== first?.workspace_id)) {
      throw usageError("The accounts of an alert are in one workspace");
    }
    const alert = await api.send<Alert>("POST", `/v1/workspaces/${first?.workspace_id}/alerts`, {
      body: {
        account_ids: watched.map(({ id }) => id),
        events,
        search,
        interval_minutes: whole(values, "interval"),
      },
    });
    return {
      json: alert,
      text: `${alertText(alert)}\nThe first check records what is there. What comes after it is an event.\nNext: vicevox events --wait --alert ${alert.id}`,
    };
  }
  const { api } = await requireSession(userAgent);
  if (verb === "delete") {
    const [id] = take(rest, "alert id");
    await api.send("DELETE", `/v1/alerts/${id}`);
    return { json: { deleted: id }, text: `Deleted the alert ${id} and its events.` };
  }
  if (verb !== "list") throw usageError(`alerts has no ${verb}`, "Run: vicevox help alerts");
  take(rest);
  const workspaces = await workspacesOf(api, workspace);
  const found = (await Promise.all(workspaces.map(({ id }) => alertsOf(api, id)))).flat();
  return {
    json: { alerts: found },
    text: found.map(alertText).join("\n") || "There is no alert. Make one: vicevox alerts create --events reply,mention",
  };
};

interface AlertEvent {
  readonly id: string;
  readonly platform: string;
  readonly kind: string;
  readonly actor: string | null;
  readonly text: string | null;
  readonly url: string | null;
  readonly created_at: string;
}

interface EventPage {
  readonly events: readonly AlertEvent[];
  readonly next_cursor: string | null;
  readonly last_event_id: string | null;
}

const eventText = ({ created_at, platform, kind, actor, text, url }: AlertEvent): string =>
  [created_at, platform, kind, actor && `@${actor}`, text && JSON.stringify(text), url]
    .filter(Boolean)
    .join("  ");

/** Where the events are, and the filters. With no alert that works, a wait would never end. */
async function eventSource(api: Api, values: Values, waits: boolean) {
  const alert = string(values, "alert");
  const name = string(values, "account");
  const wanted = string(values, "workspace");
  const account = name === undefined ? undefined : await oneAccount(api, name, wanted);
  const query = {
    account_id: account?.id,
    kind: string(values, "kind"),
    limit: whole(values, "limit"),
  };
  if (alert !== undefined) return { path: `/v1/alerts/${alert}/events`, query };
  const workspace = account?.workspace_id ?? (await oneWorkspace(api, wanted)).id;
  if (waits) {
    const all = await alertsOf(api, workspace);
    if (!all.some(({ status }) => status === "active")) {
      throw new CliError("No alert is active, so no event can come", {
        next: "Run: vicevox alerts create --events reply,mention",
      });
    }
  }
  return { path: `/v1/workspaces/${workspace}/alert-events`, query };
}

/** A lost connection or a restart of the server does not end `--follow`. */
const PASSES = 15_000;
const passes = (error: unknown): error is CliError =>
  error instanceof CliError &&
  error.exit === EXIT.failed &&
  (error.problem === undefined || error.problem.status >= 500);

const events: Handler = async ({ values, words, userAgent }) => {
  take(words);
  const follows = values.follow === true;
  const waits = follows || values.wait === true;
  let after = string(values, "after");
  const { api } = await requireSession(userAgent);
  const { path, query } = await eventSource(api, values, waits);
  if (!waits && after === undefined) {
    const page = await api.send<EventPage>("GET", path, { query });
    return { json: page, text: page.events.map(eventText).join("\n") || "There is no event yet." };
  }
  const end = follows ? Number.POSITIVE_INFINITY : endOf(values, waits ? WAIT.events : 0);
  for (;;) {
    const hold = holdUntil(end);
    let page: EventPage;
    try {
      page = await api.send<EventPage>("GET", path, { query: { ...query, after, wait: hold }, hold });
    } catch (error) {
      if (!follows || !passes(error)) throw error;
      note(`${error.message}. Trying again.`);
      await sleep(PASSES);
      continue;
    }
    after = page.last_event_id ?? after;
    if (follows) {
      for (const event of page.events) {
        process.stdout.write(`${values.json === true ? JSON.stringify(event) : eventText(event)}\n`);
      }
      continue;
    }
    if (page.events.length > 0) {
      const alert = string(values, "alert");
      const next = `vicevox events --wait --after ${after}${alert ? ` --alert ${alert}` : ""}`;
      return { json: page, text: `${page.events.map(eventText).join("\n")}\nNext: ${next}` };
    }
    if (secondsLeft(end) === 0) {
      return { json: page, text: "No new event.", exit: waits ? EXIT.timeout : EXIT.ok };
    }
  }
};

const instructions: Handler = async ({ words }) => {
  take(words);
  const markdown = (await readFile(new URL("../instructions.md", import.meta.url), "utf8")).trimEnd();
  return { json: { markdown }, text: markdown };
};

export const HANDLERS: Readonly<Record<CommandName, Handler>> = {
  sandbox,
  login,
  logout,
  check,
  accounts,
  connect,
  post,
  run,
  action,
  answer,
  alerts,
  events,
  instructions,
};
