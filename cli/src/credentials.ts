/**
 * The saved sign-in: one file that only the user can read. `VICEVOX_API_KEY` comes before it, and
 * then nothing is saved or refreshed.
 */
import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { CliError, EXIT } from "./errors.js";

export interface KeyCredential {
  readonly kind: "key";
  readonly api_key: string;
}

/** A key of `POST /v1/sandbox`, with the link that lets a person keep the sandbox. */
export interface SandboxCredential {
  readonly kind: "sandbox";
  readonly api_key: string;
  readonly workspace_id: string;
  readonly claim_url: string;
  readonly expires_at: string;
}

export interface OAuthCredential {
  readonly kind: "oauth";
  readonly client_id: string;
  readonly access_token: string;
  readonly refresh_token: string;
  readonly expires_at: string;
}

export type Credential = KeyCredential | SandboxCredential | OAuthCredential;

const FIELDS: Readonly<Record<Credential["kind"], readonly string[]>> = {
  key: ["api_key"],
  sandbox: ["api_key", "workspace_id", "claim_url", "expires_at"],
  oauth: ["client_id", "access_token", "refresh_token", "expires_at"],
};

export function credentialsPath(): string {
  const { APPDATA, XDG_CONFIG_HOME } = process.env;
  const base =
    process.platform === "win32" && APPDATA
      ? APPDATA
      : XDG_CONFIG_HOME || join(homedir(), ".config");
  return join(base, "vicevox", "credentials.json");
}

function isCredential(value: unknown): value is Credential {
  if (typeof value !== "object" || value === null || !("kind" in value)) return false;
  const fields = FIELDS[value.kind as Credential["kind"]];
  const members = value as unknown as Record<string, unknown>;
  return fields?.every((field) => typeof members[field] === "string") ?? false;
}

const isMissing = (error: unknown): boolean =>
  error instanceof Error && "code" in error && error.code === "ENOENT";

export async function readCredential(): Promise<Credential | null> {
  const path = credentialsPath();
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    value = null;
  }
  if (isCredential(value)) return value;
  throw new CliError(`${path} is not a file of this version of vicevox`, {
    exit: EXIT.signIn,
    next: "Delete the file, then run: vicevox login",
  });
}

/** Writes beside the file and renames, so another vicevox never reads half of it. */
export async function writeCredential(credential: Credential): Promise<void> {
  const path = credentialsPath();
  const draft = `${path}.${randomUUID()}`;
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(draft, `${JSON.stringify(credential, null, 2)}\n`, { mode: 0o600 });
  await chmod(draft, 0o600);
  await rename(draft, path);
}

export async function deleteCredential(): Promise<void> {
  await rm(credentialsPath(), { force: true });
}
