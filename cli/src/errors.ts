/** The exit codes, which `vicevox instructions` documents. */
export const EXIT = {
  ok: 0,
  /** ViceVox or the platform refused, or the action failed. */
  failed: 1,
  /** The command itself is wrong. */
  usage: 2,
  /** There is no key, or the key does not work. */
  signIn: 3,
  /** A person must do a step first. */
  person: 4,
  /** The wait ended before the result. */
  timeout: 5,
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** The body of a refusal of the API (RFC 9457), with the members that some codes add. */
export interface Problem {
  readonly status: number;
  readonly title: string;
  readonly detail: string;
  readonly code?: string;
  readonly [member: string]: unknown;
}

export interface CliErrorOptions {
  readonly exit?: ExitCode;
  /** What to do about it: a command or a page. */
  readonly next?: string;
  readonly problem?: Problem;
}

/** An error that the user reads: what is wrong, and what to do. */
export class CliError extends Error {
  readonly exit: ExitCode;
  readonly next: string | undefined;
  readonly problem: Problem | undefined;

  constructor(message: string, options: CliErrorOptions = {}) {
    super(message);
    this.exit = options.exit ?? EXIT.failed;
    this.next = options.next;
    this.problem = options.problem;
  }
}

export const usageError = (message: string, next?: string): CliError =>
  new CliError(message, next === undefined ? { exit: EXIT.usage } : { exit: EXIT.usage, next });

/** The codes that only a person can lift: the plan, or an act that a key may not do. */
const FOR_A_PERSON = new Set(["person_required", "workspace_paused"]);

/** What to do about a refusal, from the members that the API sends with it. */
function nextOf(problem: Problem): string | undefined {
  const { code } = problem;
  if (code === "sandbox_key") {
    return "The person signs up with the claim link of `vicevox check`. For real accounts, then run: vicevox login";
  }
  if (typeof problem.upgrade === "string") {
    return problem.detail.includes(problem.upgrade) ? undefined : `The person opens ${problem.upgrade}`;
  }
  if (typeof problem.retry_at === "string") return `Try again after ${problem.retry_at}`;
  if (code === "duplicate_text") {
    return `Read the earlier action: vicevox action ${String(problem.action_id)}`;
  }
  return code === undefined ? undefined : `https://vicevox.com/docs/errors.md explains ${code}`;
}

export function refusal(problem: Problem): CliError {
  if (problem.status === 401) {
    return new CliError("ViceVox does not accept the key: it is wrong, revoked or expired", {
      exit: EXIT.signIn,
      next: "Run: vicevox login",
      problem,
    });
  }
  const person = problem.status === 402 || FOR_A_PERSON.has(problem.code ?? "");
  const next = nextOf(problem);
  return new CliError(problem.detail || problem.title, {
    exit: person ? EXIT.person : EXIT.failed,
    problem,
    ...(next === undefined ? {} : { next }),
  });
}
