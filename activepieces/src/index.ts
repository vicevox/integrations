import { createCustomApiCallAction } from '@activepieces/pieces-common';
import { createPiece } from '@activepieces/pieces-framework';
import { PieceCategory } from '@activepieces/shared';

import { createPost } from './lib/actions/create-post';
import { reply } from './lib/actions/reply';
import { runAnyAction } from './lib/actions/run-any-action';
import { sendMessage } from './lib/actions/send-message';
import { vicevoxAuth } from './lib/common/auth';
import { API_URL } from './lib/common/client';
import { newSocialEvent } from './lib/triggers/new-social-event';

export const vicevox = createPiece({
  displayName: 'ViceVox',
  description: 'Posts, replies to comments and answers messages from your own accounts on 43 social platforms.',
  minimumSupportedRelease: '0.82.0',
  logoUrl: 'https://vicevox.com/icons/icon-512.png',
  authors: ['zhom'],
  categories: [PieceCategory.MARKETING, PieceCategory.COMMUNICATION],
  auth: vicevoxAuth,
  actions: [
    createPost,
    reply,
    sendMessage,
    runAnyAction,
    createCustomApiCallAction({
      auth: vicevoxAuth,
      baseUrl: () => API_URL,
      authMapping: async (auth) => ({ Authorization: `Bearer ${auth.secret_text.trim()}` }),
    }),
  ],
  triggers: [newSocialEvent],
});
