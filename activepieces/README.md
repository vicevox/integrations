# ViceVox for Activepieces

A piece for [Activepieces](https://www.activepieces.com) that works in your own social media accounts through
[ViceVox](https://vicevox.com): X, Instagram, Facebook, LinkedIn, TikTok, Threads, Bluesky, Reddit, YouTube and
34 more platforms.

## Install

In Activepieces, open **Platform Admin > Setup > Pieces > Install Piece**, choose **NPM Registry** and enter
`@vicevox/piece-vicevox` with the newest version.

## Set up

1. Sign up at [vicevox.com](https://vicevox.com) and add your accounts. ViceVox has a 7-day trial and costs
   USD 29 to 399 a month. To build a flow first, add a sandbox account under **Developers**: it needs no plan, and
   its posts go to no real site.
2. Under **Developers**, create an API key with the scopes `content_publish`, `content_read`, `content_write`,
   `inbox_read` and `integrations_manage`. For the trigger, do not limit the key to workspaces.
3. Add a ViceVox step to a flow and connect with the key.

## Triggers

| Trigger | Starts a flow when |
| --- | --- |
| New Social Event | an account gets a comment, mention, message, quote, follower, like or repost |

The trigger makes its own webhook and alert in ViceVox and removes both when you turn the flow off. ViceVox checks
the accounts every 30 minutes, or every 10, 60 or 180 as you choose. Activepieces needs a public https address.

## Actions

| Action | Does |
| --- | --- |
| Create Post | publishes a post with media, a title, a link, a thread or a time to go out |
| Reply to Post or Comment | replies by the URL that the trigger gives |
| Send Direct Message | sends a message to a handle, a profile or a conversation |
| Run Any Action | runs any other [action type](https://vicevox.com/docs/actions), such as `like`, `follow` or `search` |
| Custom API Call | calls any route of the [API](https://vicevox.com/docs) |

Retries are off for actions that write. With a **Unique Key**, a second run gives the first post back and nothing
goes out twice.

## Tests

`npm test` checks the types, builds the package and tests it against a stand-in for the API. `sh test/run.sh 0.95.0`
installs it in a real Activepieces and runs two flows against a ViceVox sandbox account.

## Help

Open an [issue](https://github.com/vicevox/integrations/issues) or write to contact@vicevox.com.

[MIT license](LICENSE). ViceVox is not affiliated with Activepieces or with the platforms.
