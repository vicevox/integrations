# Privacy

The plugin sends your requests to the ViceVox API at https://api.vicevox.com and to no other service.

## What is sent

- your ViceVox API key, as the credential of each request
- the parameters of the tool that runs: account IDs, texts, titles, media URLs, post URLs, handles and times

ViceVox then acts on the social accounts that you connected to it, so a post, a reply or a message goes to the
platform of the account. When you give a media URL, ViceVox downloads the file from it.

The answers have what the tool read: your accounts, posts, comments, messages, notifications and profiles. They can
have names, handles and texts of other people. The test of the key also returns the email address of your ViceVox
account. The plugin does not show or store it.

## What is stored

The plugin itself stores and logs nothing. Dify stores the key encrypted, with the other credentials of your
workspace. The results of a tool are part of the logs of your Dify app.

ViceVox stores the actions that you run through the plugin and their results. See the
[ViceVox privacy policy](https://vicevox.com/legal/privacy).

The plugin collects no other user data and has no telemetry.

Questions: contact@vicevox.com
