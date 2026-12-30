import { createAction, Property } from '@activepieces/pieces-framework';

import { vicevoxAuth } from '../common/auth';
import { runAction, written } from '../common/client';
import { NO_RETRY, WRITTEN_FIELDS } from '../common/fields';
import { accountId, uniqueKey } from '../common/props';

export const reply = createAction({
  auth: vicevoxAuth,
  name: 'reply',
  displayName: 'Reply to Post or Comment',
  description: 'Replies to a post or a comment, by its URL.',
  aiMetadata: {
    description:
      "Replies to a post or a comment from the user's own social account. It is public. The trigger New Social Event gives the URL. Repeating the call replies again, except with the same unique key.",
    idempotent: false,
  },
  outputSchema: { fields: WRITTEN_FIELDS },
  errorHandlingOptions: NO_RETRY,
  props: {
    account_id: accountId,
    target: Property.ShortText({ displayName: 'Post URL', description: 'The URL of the post or the comment.', required: true }),
    text: Property.LongText({ displayName: 'Text', required: true }),
    unique_key: uniqueKey,
  },
  async run({ auth, propsValue: { account_id: account, target, text, unique_key: unique } }) {
    return written(await runAction(auth.secret_text, account, 'reply', { target, text }, unique));
  },
});
