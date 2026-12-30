=== ViceVox: Post to Social Media ===
Contributors: vicevox
Tags: social media, auto post, share, instagram, linkedin
Requires at least: 6.4
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 1.0.0
License: GPL-2.0-or-later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Shares each new post to your own accounts on X, Instagram, Facebook, LinkedIn, Threads, Bluesky, Mastodon and 10 more platforms.

== Description ==

When you publish a post, this plugin shares it to the social media accounts that you choose. It uses [ViceVox](https://vicevox.com), a paid service that posts from your own accounts.

* Choose the accounts for all new posts, or for one post in the box next to the editor.
* Write the text with {title}, {excerpt}, {url} and {site}, and change it for one post.
* The featured image and its alt text go with the post.
* The box shows the link of each post, or why an account did not post.
* A post goes out about a minute after you publish it. When WordPress tries again, nothing goes out twice.
* An article that is public already is never shared by itself. You can share it when you save it.

It works in the block editor and in the classic editor, and with posts that you schedule.

= Platforms =

X, Instagram, Facebook, LinkedIn, Threads, Bluesky, Mastodon, YouTube (channel posts), Substack Notes, VK, Tumblr, LINE, Google Business Profile, Quora, MeWe, Nostr and Farcaster. Instagram needs a featured image. Quora, MeWe, Nostr and Farcaster get the text only.

ViceVox works on more platforms, such as Reddit, Pinterest and TikTok. A post there needs a community, a board or a video, so this plugin does not list them.

= What you need =

An account at [vicevox.com](https://vicevox.com). It has a 7-day trial and then costs USD 29 to 399 a month. A sandbox account needs no plan. Its posts go to no real site, so you can try the plugin with it.

= Source code =

The plugin has no build step and no scripts. Development is at [github.com/vicevox/integrations](https://github.com/vicevox/integrations/tree/main/wordpress).

== External services ==

The plugin sends requests to the ViceVox API at `https://api.vicevox.com`. It sends none before you save an API key.

* When you open the settings or a post, it reads the names of your social media accounts. It keeps the list for 10 minutes.
* When a post is shared, it sends the text of the share, and the featured image with its file name and alt text. The image goes to the storage address that the API gives. ViceVox then posts from your accounts, so the text and the image become public on the platforms that you chose.
* After that, it asks once a minute if the posts are live, 30 times at most.

Each request has your API key and, as each request of WordPress, the address of your site in the user agent. The plugin has no tracking.

ViceVox is provided by ViceVox: [terms of service](https://vicevox.com/legal/terms), [privacy policy](https://vicevox.com/legal/privacy).

== Installation ==

1. In wp-admin, open Plugins > Add New, search for "ViceVox", install and activate it.
2. At vicevox.com, add your accounts. Under Developers, create an API key with the scopes content_read, content_write and content_publish.
3. Open Settings > ViceVox and save the key. Then choose the accounts and the text for new posts.

You can also set the key in wp-config.php: `define( 'VICEVOX_API_KEY', 'btk1_...' );`

== Frequently Asked Questions ==

= Does it share my old posts? =

No. It shares a post when it becomes public for the first time. For an old post, open it, tick "Share it when I save" and save.

= Can I share custom post types? =

Yes, with the filter `vicevox_post_types`:

`add_filter( 'vicevox_post_types', function ( $types ) { $types[] = 'product'; return $types; } );`

= Why did a post not go out? =

The box next to the post shows the reason in the words of ViceVox, for example a text that is too long for a platform. WordPress runs the share with WP-Cron, which needs a visit to your site or a real cron job.

= Who can share a post? =

Each user who can publish posts. Only administrators see the settings. Nobody sees the API key after it is saved.

== Screenshots ==

1. The box next to a post: accounts, text and featured image.
2. The links of the posts after the share.
3. The settings for new posts.

== Changelog ==

= 1.0.0 =
* First release.
