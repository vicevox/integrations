/** Each command of the guide and the README runs as it is written. */
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { COMMANDS } from "../dist/commands.js";
import { acme, demo, KEY } from "./api.mjs";
import { world } from "./cli.mjs";

const read = (name) => readFile(new URL(`../${name}`, import.meta.url), "utf8");
const MAIN = fileURLToPath(new URL("../dist/main.js", import.meta.url));

/** The blocks in ```bash fences, and the commands inside a sentence. */
function samples(markdown) {
  const blocks = [...markdown.matchAll(/```bash\n([\s\S]*?)```/g)].map(([, code]) => code);
  const inline = [...markdown.replace(/```[\s\S]*?```/g, "").matchAll(/`((?:npx -y )?vicevox [^`]+)`/g)]
    .map(([, code]) => code)
    .filter((code) => !code.includes("<"));
  return [...blocks, ...inline];
}

describe("the guide", { concurrency: true }, () => {
  for (const name of ["instructions.md", "README.md"]) {
    it(`${name}: each command works`, { skip: process.platform === "win32" }, async (t) => {
      const commands = samples(await read(name))
        .map((code) => code.replace(/^npm install .*$/m, "").trim())
        // The browser sign-in has its own test.
        .filter((code) => code !== "" && !/^vicevox login$/m.test(code));
      assert.ok(commands.length > 2);
      await Promise.all(
        commands.map(async (code) => {
          // A command that names no account means the only one there is.
          const accounts = code.includes("x/acme") ? [demo, acme] : [demo];
          const { run, home } = await world(t, { accounts });
          const bin = await binOf(home);
          await writeFile(join(home, "post.txt"), "A long text");
          await writeFile(join(home, "key.txt"), KEY);
          const more = {
            PATH: `${bin}${delimiter}${process.env.PATH}`,
            ALERT_ID: demo.id,
            LAST_EVENT_ID: demo.id,
            POST_URL: "https://vicevox.com/sandbox/lena_sample/s1",
          };
          const { code: exit, err } = await run("sh", ["-ec", code], { more });
          assert.equal(exit, 0, `${code}\n${err}`);
        }),
      );
    });
  }

  it("names every command, and no other", async () => {
    const names = new Set(COMMANDS.map(({ name }) => name));
    const readme = await read("README.md");
    for (const name of names) assert.match(readme, new RegExp(`\`(?:vicevox )?${name}\\b`), name);
    for (const text of [readme, await read("instructions.md")]) {
      for (const [, word] of text.matchAll(/`(?:npx -y )?vicevox ([a-z]+)/g)) {
        assert.ok(names.has(word) || word === "help", word);
      }
    }
  });
});

/** A folder with `vicevox` and `npx -y vicevox`, for the PATH of the shell. */
async function binOf(home) {
  const bin = join(home, "bin");
  await mkdir(bin);
  const script = (skip) => `#!/bin/sh\n${skip}exec "${process.execPath}" "${MAIN}" "$@"\n`;
  await writeFile(join(bin, "vicevox"), script(""), { mode: 0o755 });
  await writeFile(join(bin, "npx"), script("shift 2\n"), { mode: 0o755 });
  return bin;
}
