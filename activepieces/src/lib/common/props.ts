import { type DropdownState, Property } from '@activepieces/pieces-framework';

import { vicevoxAuth } from './auth';
import { get } from './client';

export type Account = { id: string; platform: string; handle: string | null; label: string; workspace_id: string };
type Workspace = { id: string; name: string };

const closed = (placeholder: string): DropdownState<string> => ({ disabled: true, options: [], placeholder });

async function load(options: () => Promise<DropdownState<string>['options']>): Promise<DropdownState<string>> {
  try {
    return { disabled: false, options: await options() };
  } catch (error) {
    return closed(error instanceof Error ? error.message : 'ViceVox did not answer.');
  }
}

const listWorkspaces = (key: string) => get<Workspace[]>(key, '/v1/agency/workspaces');

const listAccounts = async (key: string, workspaceId: string) =>
  (await get<{ accounts: Account[] }>(key, `/v1/workspaces/${workspaceId}/accounts`)).accounts;

const optionOf = ({ id, handle, label, platform }: Account) => ({ value: id, label: `${handle ?? label} (${platform})` });

export const accountId = Property.Dropdown({
  auth: vicevoxAuth,
  displayName: 'Account',
  description: 'The social account that acts.',
  required: true,
  refreshers: [],
  options: async ({ auth }) => {
    if (!auth) return closed('Connect ViceVox first.');
    return await load(async () => {
      const key = auth.secret_text;
      const lists = await Promise.all((await listWorkspaces(key)).map(({ id }) => listAccounts(key, id)));
      return lists.flat().map(optionOf);
    });
  },
});

export const workspaceId = Property.Dropdown({
  auth: vicevoxAuth,
  displayName: 'Workspace',
  required: true,
  refreshers: [],
  options: async ({ auth }) => {
    if (!auth) return closed('Connect ViceVox first.');
    return await load(async () => (await listWorkspaces(auth.secret_text)).map(({ id, name }) => ({ value: id, label: name })));
  },
});

export const accountIds = Property.MultiSelectDropdown({
  auth: vicevoxAuth,
  displayName: 'Accounts',
  description: 'The accounts to watch. Each one must have each event that you select.',
  required: true,
  refreshers: ['workspace_id'],
  options: async ({ auth, workspace_id: workspace }) => {
    if (!auth || typeof workspace !== 'string') return closed('Select a workspace first.');
    return await load(async () => (await listAccounts(auth.secret_text, workspace)).map(optionOf));
  },
});

export const mediaUrls = Property.Array({
  displayName: 'Media URLs',
  description: 'Public https URLs of images, of one video or of a PDF.',
  required: false,
});

export const uniqueKey = Property.ShortText({
  displayName: 'Unique Key',
  description:
    'A value that is different for each post, for example the ID of a row. If the flow runs again with the same value, you get the first post and nothing goes out twice.',
  required: false,
});
