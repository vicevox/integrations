<?php
/**
 * Plugin Name:       ViceVox: Post to Social Media
 * Plugin URI:        https://vicevox.com/integrations/wordpress
 * Description:       Shares each new post to your own accounts on X, Instagram, Facebook, LinkedIn, Threads, Bluesky, Mastodon and 10 more platforms.
 * Version:           1.0.0
 * Requires at least: 6.4
 * Requires PHP:      7.4
 * Author:            ViceVox
 * Author URI:        https://vicevox.com
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       vicevox
 *
 * @package ViceVox
 */

namespace ViceVox;

defined( 'ABSPATH' ) || exit;

const VERSION = '1.0.0';

require_once __DIR__ . '/includes/class-options.php';
require_once __DIR__ . '/includes/class-client.php';
require_once __DIR__ . '/includes/class-share.php';
require_once __DIR__ . '/includes/class-sharer.php';

Sharer::hook();

if ( is_admin() ) {
	require_once __DIR__ . '/includes/class-settings-page.php';
	require_once __DIR__ . '/includes/class-share-box.php';
	Settings_Page::hook();
	Share_Box::hook();
}

register_deactivation_hook( __FILE__, array( Sharer::class, 'unschedule' ) );
