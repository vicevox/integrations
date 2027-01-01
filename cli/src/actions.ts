/** Runs an action on an account and waits until it ends or needs a person. */
import { setTimeout as sleep } from "node:timers/promises";
import type { Api } from "./api.js";
import { EXIT, type ExitCode } from "./errors.js";

export interface Action {
  readonly id: string;
  readonly account_id: string;
  readonly type: string;
  readonly status: string;
  readonly result: Readonly<Record<string, unknown>> | null;
  readonly error: { readonly code: string; readonly message: string } | null;
  readonly challenge: {
    readonly kind: string;
    readonly message: string;
    readonly sign_in_url?: string | null;
  } | null;
}

/** The longest that one request waits. ViceVox takes at most 120 seconds. */
const HOLD = 60;
/** ViceVox answers at once while a person has a step to do, so this wait is here. */
const PERSON_PAUSE = 5_000;

export const isRunning = ({ status }: Action): boolean => status === "queued" || status === "running";

export const secondsLeft = (end: number): number => Math.max(0, Math.ceil((end - Date.now()) / 1000));

/** The longest hold of the next request that still ends in time. */
export const holdUntil = (end: number): number => Math.min(HOLD, secondsLeft(end));

/** Reads the action until it is not queued or running any more, or until `end`. */
export async function follow(api: Api, action: Action, end: number): Promise<Action> {
  let now = action;
  while (isRunning(now) && secondsLeft(end) > 0) {
    const hold = holdUntil(end);
    now = await api.send("GET", `/v1/actions/${now.id}`, { query: { wait: hold }, hold });
  }
  return now;
}

/** Follows the action also while it waits for the person. */
export async function followPerson(api: Api, action: Action, end: number): Promise<Action> {
  let now = await follow(api, action, end);
  while (now.status === "needs_input" && secondsLeft(end) > 0) {
    await sleep(Math.min(PERSON_PAUSE, secondsLeft(end) * 1000));
    now = await follow(api, await api.send("GET", `/v1/actions/${now.id}`), end);
  }
  return now;
}

/** An action as the terminal shows it, with the exit code of the command. */
export function describe(action: Action): { readonly text: string; readonly exit: ExitCode } {
  const { id, type, status, result, error, challenge } = action;
  switch (status) {
    case "succeeded": {
      if (typeof result?.url === "string") return { text: `${type}: ${result.url}`, exit: EXIT.ok };
      const { type: shape, ...members } = result ?? {};
      const empty = Object.values(members).every((value) => value === null || value === undefined);
      return {
        text: empty ? `${type}: ${shape ?? "done"}` : JSON.stringify(result, null, 2),
        exit: EXIT.ok,
      };
    }
    case "scheduled":
      return { text: `${type} is planned. Its id: ${id}`, exit: EXIT.ok };
    case "needs_input": {
      const link = challenge?.sign_in_url;
      return {
        text: [
          `${type} waits for a person: ${challenge?.message ?? "the platform asks for something"}`,
          link ? `The person opens this link: ${link}` : `Answer it: vicevox answer ${id} <answer>`,
          `Then run: vicevox action ${id}`,
        ].join("\n"),
        exit: EXIT.person,
      };
    }
    case "needs_approval":
      return {
        text: `${type} waits until a person approves it in ViceVox.\nThen run: vicevox action ${id}`,
        exit: EXIT.person,
      };
    case "queued":
    case "running":
      return {
        text: `${type} still runs. Do not send it again. Run: vicevox action ${id}`,
        exit: EXIT.timeout,
      };
    default:
      return {
        text: `${type} ${status}${error ? `: ${error.message} (${error.code})` : ""}`,
        exit: EXIT.failed,
      };
  }
}
