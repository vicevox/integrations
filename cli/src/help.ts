import { COMMANDS, type Command, GLOBAL_OPTIONS, type Options } from "./commands.js";

const columns = (rows: readonly (readonly [string, string])[]): string => {
  const width = Math.max(...rows.map(([left]) => left.length));
  return rows.map(([left, right]) => `  ${left.padEnd(width)}  ${right}`).join("\n");
};

const optionRows = (options: Options): (readonly [string, string])[] =>
  Object.entries(options).map(([name, { value, help }]) => [
    `--${name}${value === undefined ? "" : ` ${value}`}`,
    help,
  ]);

export const overview = (): string => `vicevox: post, reply, message and read from your own social media accounts

Usage: vicevox <command> [options]

${columns(COMMANDS.map(({ name, summary }) => [name, summary]))}

  --json on each command prints the answer of the API. vicevox help <command> has the options.

For coding agents: run \`vicevox instructions\` first.
Start with no account: vicevox sandbox
Docs: https://vicevox.com/docs/cli`;

export const helpOf = (command: Command): string =>
  [
    command.summary,
    `Usage:\n${command.usage.map((usage) => `  vicevox ${command.name} ${usage}`.trimEnd()).join("\n")}`,
    `Options:\n${columns(optionRows({ ...command.options, ...GLOBAL_OPTIONS }))}`,
    ...(command.notes ?? []),
  ].join("\n\n");
