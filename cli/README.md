# vicevox

The command line tool of [ViceVox](https://vicevox.com), social media management for AI agents. Post, reply, send
messages and read from your own accounts on X, Instagram, Facebook, LinkedIn, TikTok, Threads, Bluesky, Reddit,
YouTube and 34 more platforms, and wait for new comments, mentions and messages.

```bash
npm install -g vicevox
vicevox sandbox
vicevox post "Hello from the sandbox"
```

`vicevox sandbox` needs no sign-up: it makes an account with sample people and posts that is on no real site. Your
own accounts need a [ViceVox plan](https://vicevox.com/pricing), which has a 7-day trial and costs USD 29 to 399 a
month. Then run `vicevox login`.

## For coding agents

Tell your agent to run this, or put the line in `AGENTS.md` or `CLAUDE.md`:

```bash
npx -y vicevox instructions
```

It prints a short guide: the sign-in, the commands, the exit codes, and what only a person can do.

## Commands

| Command | Does |
| --- | --- |
| `vicevox sandbox` | makes a key and a sandbox account, with no sign-up |
| `vicevox login`, `logout` | signs in with the browser or saves an API key, and removes it |
| `vicevox check` | says what is ready and what is missing |
| `vicevox accounts` | lists the accounts |
| `vicevox connect <platform>` | adds an account: prints a link where its owner signs in |
| `vicevox post <text>` | publishes a post, also with images or a video, and prints its link |
| `vicevox run <type>` | runs any other [action](https://vicevox.com/docs/actions): `reply`, `like`, `follow`, `search` and more |
| `vicevox action <id>`, `answer <id> <answer>` | reads an action, and answers a sign-in code |
| `vicevox alerts` | makes, lists and deletes alerts for comments, mentions, messages and follows |
| `vicevox events` | reads the events, or waits for the next one |
| `vicevox instructions` | prints the guide for coding agents |

Each command takes `--json`. `vicevox help <command>` has the options, and
[vicevox.com/docs/cli](https://vicevox.com/docs/cli) has the exit codes and examples.

## The key

`vicevox login` and `vicevox sandbox` save the key in `~/.config/vicevox/credentials.json` (on Windows in
`%APPDATA%\vicevox`), which only your user can read. `VICEVOX_API_KEY` in the environment comes before it. The tool
sends requests to `api.vicevox.com` and the media storage of ViceVox, and it collects no analytics.

## Tests

`npm test` checks the types and runs each command of the guide against a stand-in for the API.

## Help

Open an [issue](https://github.com/vicevox/integrations/issues) or write to contact@vicevox.com.

[MIT license](LICENSE). ViceVox is not affiliated with the platforms.
