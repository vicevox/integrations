#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { COMMANDS, commandOf, parserOptions } from "./commands.js";
import { CliError, EXIT, type ExitCode, usageError } from "./errors.js";
import { helpOf, overview } from "./help.js";
import { HANDLERS } from "./run.js";

const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };

const print = (text: string): void => {
  process.stdout.write(`${text}\n`);
};

const isParseError = (error: unknown): error is Error =>
  error instanceof TypeError && String((error as NodeJS.ErrnoException).code).startsWith("ERR_PARSE_ARGS");

async function main(argv: readonly string[]): Promise<ExitCode> {
  const [first, ...rest] = argv;
  if (first === "--version" || first === "-v" || first === "version") {
    print(version);
    return EXIT.ok;
  }
  const asked = first === "help" ? rest[0] : first;
  if (asked === undefined || asked === "--help" || asked === "-h") {
    print(overview());
    return EXIT.ok;
  }
  const command = commandOf(asked);
  if (command === undefined) {
    const names = COMMANDS.map(({ name }) => name).join(", ");
    throw usageError(`vicevox has no command ${asked}. It has: ${names}`, "Run: vicevox --help");
  }
  if (first === "help") {
    print(helpOf(command));
    return EXIT.ok;
  }
  let parsed: ReturnType<typeof parse>;
  const parse = () =>
    parseArgs({ args: rest, options: parserOptions(command), allowPositionals: true });
  try {
    parsed = parse();
  } catch (error) {
    if (!isParseError(error)) throw error;
    throw usageError(error.message, `Run: vicevox help ${command.name}`);
  }
  const { values, positionals } = parsed;
  if (values.help === true) {
    print(helpOf(command));
    return EXIT.ok;
  }
  const call = { values, words: positionals, userAgent: `vicevox-cli/${version}` };
  const answer = await HANDLERS[command.name](call);
  print(values.json === true ? JSON.stringify(answer.json, null, 2) : answer.text);
  return answer.exit ?? EXIT.ok;
}

function report(error: unknown, json: boolean): ExitCode {
  if (!(error instanceof CliError)) {
    const reason = error instanceof Error ? error.message : String(error);
    process.stderr.write(`vicevox stopped: ${reason}\nReport it: https://github.com/vicevox/integrations/issues\n`);
    return EXIT.failed;
  }
  const { message, next, problem, exit } = error;
  if (json) print(JSON.stringify({ error: { ...problem, message, next: next ?? null } }, null, 2));
  else process.stderr.write(`${message}\n${next === undefined ? "" : `${next}\n`}`);
  return exit;
}

// `vicevox ... | head` closes the pipe early.
process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EPIPE") process.exit(EXIT.ok);
  throw error;
});

const argv = process.argv.slice(2);
main(argv).then(
  (exit) => {
    process.exitCode = exit;
  },
  (error: unknown) => {
    process.exitCode = report(error, argv.includes("--json"));
  },
);
