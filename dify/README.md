# ViceVox

Tools for [ViceVox](https://vicevox.com), which works in your own social media accounts on 43 platforms, such as
X, Instagram, Facebook, LinkedIn, TikTok, Threads, Bluesky, Reddit, YouTube, Pinterest and Mastodon. A workflow or
an agent posts, replies to comments, answers direct messages, likes, follows and reads.

The plugin needs a ViceVox account and Dify 1.15.0 or later. ViceVox has a 7-day trial and costs USD 29 to 399 a
month. A sandbox account needs no plan, and its posts go to no real site.

Source code: https://github.com/vicevox/integrations/tree/main/dify

## Setup

1. Sign up at [vicevox.com](https://vicevox.com). Add your accounts, or a sandbox account under **Developers**.
2. Under **Developers**, create an API key. Select the scopes that your tools need (see below), and the
   accounts that Dify may use.
3. Copy the key. It starts with `btk1_` and is shown once.
4. In Dify, install the plugin, open ViceVox under the tools, select **Authorize** and paste the key.

Dify must reach `https://api.vicevox.com` over HTTPS. The plugin connects to no other address.

## Tools

| Tool | Does |
| --- | --- |
| List accounts | gives the account IDs that the other tools need |
| Create a post | publishes a post, or plans one for later |
| Reply | replies to a post or a comment |
| Send a message | sends a direct message |
| Like, follow or repost | likes, bookmarks or reposts a post, follows or unfollows a person |
| Read posts | reads the feed of an account, or searches posts |
| Get a post | reads one post and its comments |
| Read messages | lists the conversations, or reads one of them |
| Read notifications | reads likes, comments, mentions and followers |
| Get a profile | reads a profile and its counts |
| Get an action | reads the state of a post or a reply that did not end at once |
| Run any action | runs any other [action type](https://vicevox.com/docs/actions), such as `quote`, `delete_post` or `update_profile` |

Scopes of the key: `content_read` to list the accounts, `content_publish` to write, `inbox_read` to read, and
`content_write` for **Media URLs**.

## Usage in a workflow

1. **Create a post** with an account ID and a text. Set **Idempotency key** to `sys.workflow_run_id`, so that a
   second try of the same run does not post twice.
2. The outputs are `action_id`, `status` and `url`. `succeeded` means that the post is live at `url`.
3. For another status, branch:

| `status` | Do this |
| --- | --- |
| `queued`, `running` | use **Get an action** with the `action_id` a little later |
| `scheduled` | nothing. The post goes out at its time |
| `needs_approval` | a person approves the post in ViceVox |
| `needs_input` | the platform asks for a step of the owner. `json` has `challenge` with a link for it |

The read tools give their result as `json`, for example `items` with the posts.

## Usage with an agent

Add the tools to the agent and say which account to use and when it may write without asking. Posts, replies and
messages are public or reach other people. To have a person approve each write, turn on the approval of writes for
the API key in ViceVox.

## Help

Write to contact@vicevox.com or open an [issue](https://github.com/vicevox/integrations/issues). What the plugin
sends is in [PRIVACY.md](PRIVACY.md). MIT license. ViceVox is not affiliated with the platforms.
