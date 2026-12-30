import { PieceAuth } from '@activepieces/pieces-framework';

import { get } from './client';

export const vicevoxAuth = PieceAuth.SecretText({
  displayName: 'API Key',
  description: `1. In [ViceVox](https://vicevox.com), open **Developers** and create an API key.
2. Select the scopes \`content_publish\`, \`content_read\`, \`content_write\`, \`inbox_read\` and \`integrations_manage\`. For the trigger, do not limit the key to workspaces.
3. Copy the key. It starts with \`btk1_\`.

A sandbox account under **Developers** needs no plan. Real accounts need a trial or a paid plan.`,
  required: true,
  validate: async ({ auth }) => {
    try {
      await get(auth, '/v1/me');
      return { valid: true };
    } catch (error) {
      return { valid: false, error: error instanceof Error ? error.message : 'ViceVox did not answer.' };
    }
  },
});
