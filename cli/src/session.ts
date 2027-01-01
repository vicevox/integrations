/** Who runs the command: the key of the environment, or the saved sign-in. */
import { Api } from "./api.js";
import { type Credential, readCredential, writeCredential } from "./credentials.js";
import { CliError, EXIT } from "./errors.js";
import { refresh } from "./oauth.js";

export const ORIGIN = process.env.VICEVOX_API_URL || "https://api.vicevox.com";

/** An access token is renewed this long before its end, so a long poll does not outlive it. */
const RENEW_BEFORE = 3 * 60_000;

export interface Session {
  readonly api: Api;
  readonly credential: Credential;
  /** The key is from `VICEVOX_API_KEY`. */
  readonly fromEnvironment: boolean;
}

export const publicApi = (userAgent: string): Api => new Api(ORIGIN, async () => null, userAgent);

export async function findSession(userAgent: string): Promise<Session | null> {
  const key = process.env.VICEVOX_API_KEY?.trim();
  if (key) {
    const credential = { kind: "key", api_key: key } as const;
    return { api: new Api(ORIGIN, async () => key, userAgent), credential, fromEnvironment: true };
  }
  const credential = await readCredential();
  if (credential === null) return null;
  const source = credential.kind === "oauth" ? accessToken : async () => credential.api_key;
  return { api: new Api(ORIGIN, source, userAgent), credential, fromEnvironment: false };
}

export async function requireSession(userAgent: string): Promise<Session> {
  const session = await findSession(userAgent);
  if (session) return session;
  throw new CliError("You are not signed in", {
    exit: EXIT.signIn,
    next: "Run `vicevox login`, or `vicevox sandbox` to try it with no account",
  });
}

/**
 * Reads the file each time: another vicevox can have renewed the tokens, and ViceVox ends the
 * sign-in when an old refresh token comes back.
 */
async function accessToken(): Promise<string> {
  const saved = await readCredential();
  if (saved === null) {
    throw new CliError("You signed out", { exit: EXIT.signIn, next: "Run: vicevox login" });
  }
  if (saved.kind !== "oauth") return saved.api_key;
  if (Date.parse(saved.expires_at) - Date.now() > RENEW_BEFORE) return saved.access_token;
  const renewed = await refresh(ORIGIN, saved);
  await writeCredential(renewed);
  return renewed.access_token;
}
