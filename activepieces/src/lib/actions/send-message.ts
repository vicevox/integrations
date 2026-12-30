import { createAction, Property } from '@activepieces/pieces-framework';

import { vicevoxAuth } from '../common/auth';
import { runAction, written } from '../common/client';
import { NO_RETRY, WRITTEN_FIELDS } from '../common/fields';
import { accountId, uniqueKey } from '../common/props';

export const sendMessage = createAction({
  auth: vicevoxAuth,
  name: 'send_message',
  displayName: 'Send Direct Message',
  description: 'Sends a direct message to a person.',
  aiMetadata: {
    description:
      "Sends a direct message from the user's own social account to a handle, a profile URL or a conversation. Repeating the call sends it again, except with the same unique key.",
    idempotent: false,
  },
  outputSchema: { fields: WRITTEN_FIELDS },
  errorHandlingOptions: NO_RETRY,
  props: {
    account_id: accountId,
    to: Property.ShortText({ displayName: 'To', description: 'A handle, a profile URL, or the URL or ID of a conversation.', required: true }),
    text: Property.LongText({ displayName: 'Text', required: true }),
    unique_key: uniqueKey,
  },
  async run({ auth, propsValue: { account_id: account, to, text, unique_key: unique } }) {
    return written(await runAction(auth.secret_text, account, 'send_message', { to, text }, unique));
  },
});
