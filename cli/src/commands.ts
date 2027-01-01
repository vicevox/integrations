/**
 * The commands: what each one takes, for the parser and for the help. `run` is loaded only when a
 * command runs, so the site can import this table to check its samples.
 */
import type { ParseArgsConfig } from "node:util";

export interface Option {
  readonly type: "string" | "boolean";
  readonly multiple?: boolean;
  /** The name of the value in the help. */
  readonly value?: string;
  readonly help: string;
}

export type Options = Readonly<Record<string, Option>>;

export interface Command {
  readonly name: string;
  readonly summary: string;
  /** What comes after the name. */
  readonly usage: readonly string[];
  readonly options: Options;
  /** More to know, for the help of the command. */
  readonly notes?: readonly string[];
}

const ACCOUNT = {
  account: {
    type: "string",
    value: "NAME",
    help: "id, handle, label or platform/handle. Left out: the only account there is",
  },
  workspace: { type: "string", value: "NAME", help: "id, slug or name, when the key reaches more than one" },
} as const satisfies Options;

const timeout = (seconds: number): Options => ({
  timeout: { type: "string", value: "SECONDS", help: `the longest wait. Default ${seconds}` },
});

/** The default waits, in seconds. A sign-in link works for 30 minutes. */
export const WAIT = { action: 300, events: 300, login: 300, connect: 1740 } as const;

const WRITE = {
  ...ACCOUNT,
  media: { type: "string", multiple: true, value: "FILE", help: "an image, a video, a PDF or a media id. Repeat it for more" },
  alt: { type: "string", multiple: true, value: "TEXT", help: "the alt text of each --media, in the same order" },
  validate: { type: "boolean", help: "make every check and send nothing" },
  "allow-duplicate": { type: "boolean", help: "send it also when the account wrote this text before" },
  "idempotency-key": { type: "string", value: "KEY", help: "a second run with the same key gives the first action back" },
  "no-wait": { type: "boolean", help: "answer as soon as the action is queued" },
  ...timeout(WAIT.action),
} as const satisfies Options;

/** The parameters of an action that have a flag. The others go in the JSON. */
export const TEXT_PARAMS = [
  "text",
  "target",
  "user",
  "to",
  "conversation",
  "query",
  "kind",
  "feed",
  "folder",
  "title",
  "link",
  "destination",
  "visibility",
  "since",
  "cursor",
] as const;
export const NUMBER_PARAMS = ["limit", "replies"] as const;

const param = (type: string) => (name: string) =>
  [name, { type: "string", value: type, help: `the parameter \`${name}\`` }] as const;

export const GLOBAL_OPTIONS = {
  json: { type: "boolean", help: "print the answer of the API as JSON" },
  help: { type: "boolean", help: "show the help of the command" },
} as const satisfies Options;

export const COMMANDS = [
  {
    name: "sandbox",
    summary: "Start with no account: get a key and a sandbox account with sample people and posts",
    usage: [""],
    options: { workspace: ACCOUNT.workspace },
    notes: [
      "It needs no email and no card, and it reaches no real site. When you are signed in, the sandbox account goes to your own workspace.",
    ],
  },
  {
    name: "login",
    summary: "Sign in to ViceVox in a browser, or save an API key",
    usage: ["", "--with-key < key.txt"],
    options: {
      "with-key": { type: "boolean", help: "read an API key from stdin in place of the browser" },
      "no-browser": { type: "boolean", help: "only print the address" },
      ...timeout(WAIT.login),
    },
    notes: ["VICEVOX_API_KEY in the environment comes before the saved sign-in."],
  },
  { name: "logout", summary: "Remove the saved sign-in", usage: [""], options: {} },
  {
    name: "check",
    summary: "Say what is ready and what is missing, with the command that fixes it",
    usage: [""],
    options: { workspace: ACCOUNT.workspace },
  },
  {
    name: "accounts",
    summary: "List the social accounts",
    usage: [""],
    options: { workspace: ACCOUNT.workspace },
  },
  {
    name: "connect",
    summary: "Add an account, or sign one in again: prints a link for its owner",
    usage: ["<platform>", "--account NAME"],
    options: {
      ...ACCOUNT,
      label: { type: "string", value: "TEXT", help: "your name for the new account" },
      instance: { type: "string", value: "URL", help: "the server, for Mastodon, Lemmy and Listmonk" },
      wait: { type: "boolean", help: "wait until the owner signed in" },
      ...timeout(WAIT.connect),
    },
    notes: ["The link works for 30 minutes and needs no ViceVox login. The password does not go through you."],
  },
  {
    name: "post",
    summary: "Publish a post and print its link",
    usage: ["<text>", "- < text.txt"],
    options: {
      ...WRITE,
      ...Object.fromEntries(["title", "link", "destination", "visibility"].map(param("TEXT"))),
    },
    notes: ["For a thread, a poll, a story or an article, send JSON: vicevox run post '{ ... }'"],
  },
  {
    name: "run",
    summary: "Run any other action: reply, like, follow, send_message, read_feed, search and more",
    usage: ["<type> [flags]", "<type> '<json>'", "<type> - < parameters.json"],
    options: {
      ...WRITE,
      ...Object.fromEntries(TEXT_PARAMS.map(param("TEXT"))),
      ...Object.fromEntries(NUMBER_PARAMS.map(param("NUMBER"))),
    },
    notes: ["Every type and its parameters: https://vicevox.com/docs/actions.md"],
  },
  {
    name: "action",
    summary: "Read an action, and wait until it ends",
    usage: ["<id>"],
    options: timeout(WAIT.action),
  },
  {
    name: "answer",
    summary: "Answer the question of an action, such as a sign-in code",
    usage: ["<action id> <answer>"],
    options: timeout(WAIT.action),
  },
  {
    name: "alerts",
    summary: "Watch accounts for comments, mentions, messages, follows and more",
    usage: ["", "create --events reply,mention --account NAME", "create --search TEXT --account NAME", "delete <id>"],
    options: {
      ...ACCOUNT,
      account: { ...ACCOUNT.account, multiple: true },
      events: {
        type: "string",
        value: "LIST",
        help: "like, repost, reply, mention, quote, follow, message, timeline_post, following_post",
      },
      search: { type: "string", value: "TEXT", help: "watch for new posts of a search" },
      interval: { type: "string", value: "MINUTES", help: "10, 30, 60 or 180. Default 30" },
    },
    notes: ["A check of a real account uses usage of the plan, until you delete the alert."],
  },
  {
    name: "events",
    summary: "Read what the alerts found, or wait for the next event",
    usage: ["", "--wait [--after ID]", "--follow [--after ID]"],
    options: {
      ...ACCOUNT,
      alert: { type: "string", value: "ID", help: "only this alert" },
      kind: { type: "string", value: "LIST", help: "only these events, such as reply,mention" },
      wait: { type: "boolean", help: "wait for events after --after, oldest first" },
      follow: { type: "boolean", help: "print each event as it comes, until you stop it" },
      after: { type: "string", value: "ID", help: "the last_event_id you have. Left out: from the oldest event" },
      limit: { type: "string", value: "NUMBER", help: "1 to 200. Default 50" },
      ...timeout(WAIT.events),
    },
  },
  {
    name: "instructions",
    summary: "Print the guide for coding agents",
    usage: [""],
    options: {},
  },
] as const satisfies readonly Command[];

export type CommandName = (typeof COMMANDS)[number]["name"];

export const commandOf = (name: string): (Command & { name: CommandName }) | undefined =>
  COMMANDS.find((command) => command.name === name);

/** The options of a command in the shape of `parseArgs`. */
export function parserOptions(command: Command): NonNullable<ParseArgsConfig["options"]> {
  return Object.fromEntries(
    Object.entries({ ...command.options, ...GLOBAL_OPTIONS } as Options).map(
      ([name, { type, multiple }]) => [
        name,
        { type, multiple: multiple ?? false, ...(name === "help" ? { short: "h" } : {}) },
      ],
    ),
  );
}
