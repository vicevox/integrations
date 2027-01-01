/** The workspaces and accounts that the key reaches, and which one a command means. */
import type { Api } from "./api.js";
import { CliError, EXIT, usageError } from "./errors.js";

export interface Workspace {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
}

export interface Account {
  readonly id: string;
  readonly workspace_id: string;
  readonly platform: string;
  readonly handle: string | null;
  readonly label: string | null;
  readonly status: string;
  readonly status_reason: string | null;
}

interface AccountPage {
  readonly accounts: readonly Account[];
  readonly next_cursor: string | null;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const isId = (value: string): boolean => UUID.test(value);

/** `x/acme`: how the output names an account, and what `--account` takes. */
export const nameOf = (account: Account): string =>
  `${account.platform}/${account.handle ?? account.label ?? account.id}`;

const same = (a: string | null, b: string): boolean => a?.toLowerCase() === b.toLowerCase();

const listOf = (names: readonly string[]): string => names.map((name) => `\n  ${name}`).join("");

/** All workspaces, or the one that `--workspace` names. */
export async function workspacesOf(api: Api, wanted?: string): Promise<readonly Workspace[]> {
  const all = await api.send<readonly Workspace[]>("GET", "/v1/agency/workspaces");
  if (wanted === undefined) return all;
  const found = all.filter(
    ({ id, slug, name }) => same(id, wanted) || same(slug, wanted) || same(name, wanted),
  );
  if (found.length > 0) return found;
  throw usageError(`No workspace is named ${wanted}. The key reaches:${listOf(all.map((w) => w.slug))}`);
}

export async function oneWorkspace(api: Api, wanted?: string): Promise<Workspace> {
  const found = await workspacesOf(api, wanted);
  const [first, second] = found;
  if (first === undefined) {
    throw new CliError("The key reaches no workspace", {
      exit: EXIT.person,
      next: "The person gives the key a workspace, under Developers in ViceVox",
    });
  }
  if (second === undefined) return first;
  throw usageError(`Say which workspace, with --workspace:${listOf(found.map((w) => w.slug))}`);
}

export async function accountsOf(
  api: Api,
  workspaces: readonly Workspace[],
): Promise<readonly Account[]> {
  const pages = workspaces.map(async ({ id }) => {
    const accounts: Account[] = [];
    let cursor: string | undefined;
    do {
      const page = await api.send<AccountPage>("GET", `/v1/workspaces/${id}/accounts`, {
        query: { limit: 200, cursor },
      });
      accounts.push(...page.accounts);
      cursor = page.next_cursor ?? undefined;
    } while (cursor !== undefined);
    return accounts;
  });
  return (await Promise.all(pages)).flat();
}

/**
 * The account that `--account` names: an id, a handle, a label or `platform/handle`. Without a
 * name, the only account there is.
 */
export async function oneAccount(api: Api, wanted?: string, workspace?: string): Promise<Account> {
  if (wanted !== undefined && isId(wanted)) return api.send("GET", `/v1/accounts/${wanted}`);
  const all = await accountsOf(api, await workspacesOf(api, workspace));
  const name = wanted?.replace(/^@|(?<=\/)@/, "");
  const found =
    name === undefined
      ? all
      : all.filter(
          (account) =>
            same(account.handle, name) || same(account.label, name) || same(nameOf(account), name),
        );
  const [first, second] = found;
  if (first !== undefined && second === undefined) return first;
  if (all.length === 0) {
    throw new CliError("There is no account yet", {
      next: "Run `vicevox sandbox` for a sandbox account, or `vicevox connect <platform>`",
    });
  }
  const choices = found.length > 0 ? found : all;
  const problem = found.length > 0 ? "Say which account, with --account" : `No account is named ${wanted}`;
  throw usageError(`${problem}:${listOf(choices.map((a) => `${nameOf(a)}  ${a.id}`))}`);
}
