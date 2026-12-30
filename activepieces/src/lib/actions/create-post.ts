import { createAction, Property } from '@activepieces/pieces-framework';

import { vicevoxAuth } from '../common/auth';
import { runAction, written } from '../common/client';
import { NO_RETRY, WRITTEN_FIELDS } from '../common/fields';
import { importMedia } from '../common/media';
import { accountId, mediaUrls, uniqueKey } from '../common/props';

export const createPost = createAction({
  auth: vicevoxAuth,
  name: 'create_post',
  displayName: 'Create Post',
  description: 'Publishes a post, a thread or a post for later.',
  aiMetadata: {
    description:
      "Publishes a post from the user's own social account. It is public. With Run At it plans the post. Repeating the call posts again, except with the same unique key.",
    idempotent: false,
  },
  outputSchema: { fields: WRITTEN_FIELDS },
  errorHandlingOptions: NO_RETRY,
  props: {
    account_id: accountId,
    text: Property.LongText({ displayName: 'Text', description: 'It can be empty when the post has media.', required: false }),
    media_urls: mediaUrls,
    title: Property.ShortText({ displayName: 'Title', description: 'Where the platform has one, such as Reddit or YouTube.', required: false }),
    link: Property.ShortText({ displayName: 'Link', description: 'The link of a link post, such as on Reddit or Pinterest.', required: false }),
    destination: Property.ShortText({
      displayName: 'Destination',
      description: 'A subreddit, a board, a page, a group or a channel, when the post does not go to the account itself.',
      required: false,
    }),
    thread: Property.Array({ displayName: 'Thread', description: 'The texts that continue the post as a thread.', required: false }),
    run_at: Property.DateTime({ displayName: 'Run At', description: 'Post later, up to 30 days from now. Leave it empty to post now.', required: false }),
    unique_key: uniqueKey,
  },
  async run({ auth, propsValue }) {
    const { account_id: account, text, title, link, destination, thread, run_at: runAt } = propsValue;
    const key = auth.secret_text;
    const media = await importMedia(key, account, propsValue.media_urls);
    const fields = { text, title, link, destination, thread, media, run_at: runAt && new Date(runAt).toISOString() };
    return written(await runAction(key, account, 'post', fields, propsValue.unique_key));
  },
});
