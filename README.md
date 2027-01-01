# ViceVox integrations

Packages that connect the tools you use to [ViceVox](https://vicevox.com), which posts, replies to
comments and DMs, likes and follows from your own social media accounts on 43 platforms.

| Folder | What it is | Install |
| --- | --- | --- |
| [`cli/`](cli) | Command line tool for people, scripts and coding agents: post, run any action, wait for comments and messages | `vicevox` on npm |
| [`n8n/`](n8n) | n8n nodes: an action node, also for AI agents, and a trigger for comments, mentions and messages | `n8n-nodes-vicevox` on npm |
| [`activepieces/`](activepieces) | Activepieces piece: four actions, API calls and a trigger for comments, mentions and messages | `@vicevox/piece-vicevox` on npm |
| [`dify/`](dify) | Dify plugin with twelve tools for workflows and agents | the package in `dify/` |
| [`wordpress/`](wordpress) | WordPress plugin that shares each new post, GPL-2.0-or-later | the package from `wordpress/build.sh` |

More packages of ViceVox:

- [`vicevox/post-action`](https://github.com/vicevox/post-action): GitHub Action that posts from a workflow, for
  example at each release
- [`vicevox/comfyui`](https://github.com/vicevox/comfyui): ComfyUI node that posts the images and videos of a workflow
- [`vicevox/agent-plugin`](https://github.com/vicevox/agent-plugin): plugin for Claude Code, Codex, Cursor, Gemini
  CLI, Hermes Agent and other MCP clients

Each package uses the [ViceVox API](https://vicevox.com/docs) with an API key from **Developers** in ViceVox.
ViceVox has a 7-day trial and costs USD 29 to 399 a month. A
[sandbox account](https://vicevox.com/docs/quickstart) needs no plan, and its posts go to no real site.

## Help

Open an [issue](https://github.com/vicevox/integrations/issues) or write to contact@vicevox.com. Mail security
reports to the same address and do not open a public issue for them. ViceVox is not affiliated with the
platforms or with the makers of these tools.

## Star History

<a href="https://gitdebt.com/vicevox/integrations?ref=readme">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.gitdebt.com/api/repos/vicevox/integrations/chart.svg?theme=dark&animate=1" />
    <img alt="Cumulative GitHub stars for vicevox/integrations over time" src="https://api.gitdebt.com/api/repos/vicevox/integrations/chart.svg?theme=light&animate=1" />
  </picture>
</a>

## Contributors

<a href="https://gitdebt.com/vicevox/integrations?ref=readme">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.gitdebt.com/api/repos/vicevox/integrations/stats/contributors.svg?theme=dark&animate=1" />
    <img alt="Everyone who has landed commits in vicevox/integrations, ranked by commit count" src="https://api.gitdebt.com/api/repos/vicevox/integrations/stats/contributors.svg?theme=light&animate=1" />
  </picture>
</a>

## License

[MIT](LICENSE), except `wordpress/`, which is GPL-2.0-or-later.
