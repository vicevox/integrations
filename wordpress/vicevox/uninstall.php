<?php
/**
 * Removes the options and the post meta of the plugin, on each site of a network.
 *
 * @package ViceVox
 */

namespace ViceVox;

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

require_once __DIR__ . '/includes/class-options.php';
require_once __DIR__ . '/includes/class-share.php';

/**
 * Cleans the current site.
 */
function delete_site_data(): void {
	delete_option( Options::API_KEY );
	delete_option( Options::DEFAULTS );
	delete_transient( 'vicevox_accounts' );
	foreach ( array( Share::CHOICE, Share::RESULTS, Share::ROUND, Share::AGAIN ) as $key ) {
		delete_post_meta_by_key( $key );
	}
}

if ( is_multisite() ) {
	$vicevox_sites = get_sites(
		array(
			'fields' => 'ids',
			'number' => 0,
		)
	);
	foreach ( $vicevox_sites as $vicevox_site ) {
		switch_to_blog( $vicevox_site );
		delete_site_data();
		restore_current_blog();
	}
} else {
	delete_site_data();
}
