/** Runs the built command in a home folder of its own. */
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { KEY, startApi } from "./api.mjs";

const MAIN = fileURLToPath(new URL("../dist/main.js", import.meta.url));

/** An API and a home for one test. `key: null` starts signed out. */
export async function world(test, { key = KEY, ...options } = {}) {
  const api = await startApi(options);
  const home = await mkdtemp(join(tmpdir(), "vicevox-cli-"));
  test.after(async () => {
    api.close();
    await rm(home, { recursive: true, force: true });
  });
  const env = {
    PATH: process.env.PATH,
    HOME: home,
    XDG_CONFIG_HOME: home,
    APPDATA: home,
    VICEVOX_API_URL: api.origin,
    ...(key === null ? {} : { VICEVOX_API_KEY: key }),
  };
  /** Runs `command [args]`. `until` can stop it, from what it printed so far. */
  const run = (command, args, { input = "", until, more = {} } = {}) =>
    new Promise((resolve, reject) => {
      const child = spawn(command, args, { env: { ...env, ...more }, cwd: home });
      const seen = { out: "", err: "" };
      const read = (name) => (chunk) => {
        seen[name] += chunk;
        if (until?.(seen)) child.kill();
      };
      child.stdout.on("data", read("out"));
      child.stderr.on("data", read("err"));
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, ...seen }));
      child.stdin.end(input);
    });
  const cli = (args, options) => run(process.execPath, [MAIN, ...args], options);
  return { ...api, home, credentials: join(home, "vicevox", "credentials.json"), run, cli };
}
