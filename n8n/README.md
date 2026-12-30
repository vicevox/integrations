# n8n-nodes-vicevox

[n8n](https://n8n.io) community nodes for [ViceVox](https://vicevox.com). They post, reply to comments, answer
direct messages, like, follow and read on 43 social platforms, from your own accounts.

- **ViceVox** runs actions on an account: X, Instagram, Facebook, LinkedIn, TikTok, Threads, Bluesky, Reddit,
  YouTube, Pinterest, Mastodon, Telegram, Discord and more. An AI agent can use it as a tool.
- **ViceVox Trigger** starts a workflow on a new comment, mention, message, follower or post.

The nodes have no dependencies, and they send requests to `api.vicevox.com` only. An upload goes to the storage
address that this API gives.

## Install

In n8n, open **Settings > Community nodes > Install** and enter `n8n-nodes-vicevox`. The
[n8n guide](https://docs.n8n.io/integrations/community-nodes/installation/) has more ways.

Tested with n8n 2.50.

## Set up

1. Sign up at [vicevox.com](https://vicevox.com) and add your accounts. ViceVox has a 7-day trial and costs
   USD 29 to 399 a month. To build a workflow first, add a sandbox account under **Developers**: it needs no
   plan, and its posts go to no real site.
2. Under **Developers**, create an API key with the scopes `content_publish`, `content_read`, `content_write`,
   `inbox_read` and `integrations_manage`. For the trigger, do not limit the key to workspaces.
3. In n8n, make a **ViceVox API** credential with the key.

## ViceVox node

| Resource | Operations |
| --- | --- |
| Post | Create, Reply, Quote, Repost, Like, Bookmark, Delete, Get, Get Feed, Search |
| Message | Send, Get Conversation, Get Many Conversations |
| Person | Follow, Unfollow, Get Profile, Get Followers, Get Following |
| Notification | Get Many |
| Media | Upload, Import From URL |
| Account | Get, Get Many |
| Action | Run any [action type](https://vicevox.com/docs/actions) of the API, Get |

A post or a message can carry images, a video or a PDF from binary fields, from public URLs or from the ViceVox
media library. **Post Fields** adds a title, a destination such as a subreddit, a link, tags or a thread.

The node waits until the platform has the post and returns its `url`. Under **Options** you can post later,
shorten the wait, or set an idempotency key. When n8n tries an item again in the same execution, ViceVox returns
the first action and does not post twice.

An action can stop for a person: `needs_approval` when the key's writes need approval, or `needs_input` when a
platform asks for a code. The output then has the `status`, the `action_id` and what to do.

## ViceVox Trigger node

Choose the workspace, the accounts and the events, and activate the workflow. The node makes its own webhook and
alert in ViceVox and removes both when you deactivate the workflow. n8n must have a public https address.

| Trigger on | Starts when |
| --- | --- |
| Social Event | a comment, mention, message, quote, like, repost, follower or post comes |
| Action Finished | a post, a reply or another action succeeded, failed or was canceled |
| Action Needs Approval | a write waits for a person |
| Action Needs Input | a platform asks for a code or another step of the owner |
| Account Status Changed | an account signed out, was blocked or works again |
| Scheduled Post Deferred | a post of the calendar waits for usage, a plan or a paused workspace |

ViceVox checks the accounts every 30 minutes, or every 10, 60 or 180 as you choose. The first check records what is
there and starts nothing. Word filters keep only the events that you want.

The node checks the signature of each delivery and starts a workflow once for each event.

## Example: answer comments with a person in the loop

1. **ViceVox Trigger**: Social Event, *Reply or Comment*
2. **AI Agent**: write an answer to `{{ $json.text }}`
3. **Slack**, *Send and Wait for Response*: show the comment and the answer, and ask for approval
4. **ViceVox**, Post: Reply, **Post URL** `{{ $('ViceVox Trigger').item.json.url }}`, **Text** the approved answer

## Help

Open an [issue](https://github.com/vicevox/integrations/issues) or write to contact@vicevox.com.

[MIT license](LICENSE). ViceVox is not affiliated with n8n or with the platforms.
