<?php
/**
 * Checks of the plugin inside a real WordPress: wp eval-file site.php (see run.sh).
 * It posts to a ViceVox sandbox account. Use a test site.
 *
 * @package ViceVox
 */

use ViceVox\Client;
use ViceVox\Options;
use ViceVox\Settings_Page;
use ViceVox\Share;
use ViceVox\Share_Box;
use ViceVox\Sharer;

$plugin = WP_PLUGIN_DIR . '/vicevox/includes';
require_once "$plugin/class-settings-page.php";
require_once "$plugin/class-share-box.php";
wp_set_current_user( 1 );

$is = static function ( $expected, $actual, string $name ): void {
	if ( $expected !== $actual ) {
		WP_CLI::error( $name . "\nexpected: " . var_export( $expected, true ) . "\nactual:   " . var_export( $actual, true ) );
	}
	WP_CLI::log( "ok: $name" );
};
$tag = wp_generate_password( 8, false );

// The settings.
$is( '', Settings_Page::clean_key( 'hello' ), 'a wrong key is refused' );
update_option( Options::API_KEY, 'btk1_' . str_repeat( 'x', 40 ) );
$is( true, is_wp_error( Client::accounts() ), 'an unknown key gives an error' );
update_option( Options::API_KEY, getenv( 'VICEVOX_API_KEY' ) );
$is( getenv( 'VICEVOX_API_KEY' ), Settings_Page::clean_key( '' ), 'an empty field keeps the key' );
$id = '0199a1b2-1111-7000-8000-000000000001';
$is( array( $id ), Options::clean( array( 'accounts' => array( $id, $id, "$id\n", '../me', 3 ) ) )['accounts'], 'only IDs are accounts' );
$is( Options::TEMPLATE, Options::clean( array( 'text' => ' ' ) )['text'], 'an empty text is the template' );

$accounts = Client::accounts();
$is( false, is_wp_error( $accounts ), 'the accounts load' );
$account = current( array_filter( $accounts, static fn( $a ) => 'sandbox' === $a['platform'] && getenv( 'VICEVOX_HANDLE' ) === $a['handle'] ) );
$is( 'sandbox', $account['platform'] ?? null, 'the sandbox account is there' );
ob_start();
Settings_Page::render();
$page = ob_get_clean();
$is( false, strpos( $page, getenv( 'VICEVOX_API_KEY' ) ), 'the page does not show the key' );
$is( true, false !== strpos( $page, 'value="' . $account['id'] . '"' ), 'the page lists the account' );

$run = static function ( int $post_id ): array {
	for ( $i = 0; $i < 20; $i++ ) {
		wp_clear_scheduled_hook( Sharer::EVENT, array( $post_id ) );
		do_action( Sharer::EVENT, $post_id );
		if ( ! wp_next_scheduled( Sharer::EVENT, array( $post_id ) ) ) {
			break;
		}
		sleep( 2 );
	}
	return array_values( Share::results( $post_id ) );
};
$post = static fn( array $more ) => wp_insert_post( $more + array( 'post_title' => "Tom &amp; Jerry's {url} $tag", 'post_content' => 'One two.' ) );

// Nothing goes out while the site did not choose it.
$quiet = $post( array( 'post_status' => 'publish' ) );
$is( array(), $run( $quiet ), 'off by default' );
$is( '', get_post_meta( $quiet, Share::ROUND, true ), 'and it does not count as shared' );

// The defaults share a new post one time, with its image.
update_option( Options::DEFAULTS, array( 'on' => true, 'accounts' => array( $account['id'] ), 'text' => '{title} | {site}' ) );
$draft = $post( array( 'post_status' => 'draft' ) );
require_once ABSPATH . 'wp-admin/includes/image.php';
$file = wp_upload_bits( "$tag.png", null, base64_decode( 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' ) );
$image = wp_insert_attachment( array( 'post_mime_type' => 'image/png', 'post_title' => 'Pixel', 'post_status' => 'inherit' ), $file['file'], $draft );
update_post_meta( $image, '_wp_attachment_image_alt', 'One pixel' );
set_post_thumbnail( $draft, $image );
$is( false, wp_next_scheduled( Sharer::EVENT, array( $draft ) ), 'a draft plans nothing' );
wp_publish_post( $draft );
$is( true, (bool) wp_next_scheduled( Sharer::EVENT, array( $draft ) ), 'publishing plans the share' );
$results = $run( $draft );
$is( 'succeeded', $results[0]['status'], 'the post is live: ' . ( $results[0]['error'] ?? '' ) );
$is( 1, preg_match( '#^https://vicevox\.com/sandbox/#', $results[0]['url'] ), 'it has a URL' );
$parts = explode( '/', $results[0]['url'] );
$live  = json_decode( wp_remote_retrieve_body( wp_remote_get( Client::API_URL . "/v1/sandbox/posts/{$parts[4]}/{$parts[5]}" ) ), true );
$is( "Tom & Jerry\u{2019}s {url} $tag | Acme", $live['text'], 'the text has the values of the post' );
$is( 1, $live['images'], 'the featured image went with it' );
wp_update_post( array( 'ID' => $draft, 'post_status' => 'draft' ) );
wp_publish_post( $draft );
$is( false, wp_next_scheduled( Sharer::EVENT, array( $draft ) ), 'publishing it again does not share it again' );

// The box of a post.
$save = static function ( int $post_id, array $values ): void {
	$_POST = array( Share_Box::NONCE => wp_create_nonce( Share_Box::NONCE ), Share_Box::FIELD => wp_slash( $values ) );
	Share_Box::save( $post_id );
	$_POST = array();
};
ob_start();
Share_Box::render( get_post( $draft ) );
$box = ob_get_clean();
$is( true, false !== strpos( $box, $results[0]['url'] ), 'the box links the post' );
$save( $draft, array( 'on' => '1', 'accounts' => array( $account['id'] ), 'text' => "Again \"it's\" $tag" ) );
$is( "Again \"it's\" $tag", Share::choice( $draft )['text'], 'the box keeps quotes' );
$again = $run( $draft );
$is( 'succeeded', $again[0]['status'], 'a person can share it again' );
$is( true, $again[0]['url'] !== $results[0]['url'], 'that is a second post' );
$save( $draft, array( 'accounts' => array( $account['id'] ), 'text' => 'x' ) );
$is( false, wp_next_scheduled( Sharer::EVENT, array( $draft ) ), 'a save without the tick shares nothing' );

// The block editor publishes first and saves the box after it.
$late = $post( array( 'post_status' => 'publish' ) );
$save( $late, array( 'accounts' => array( $account['id'] ), 'text' => 'x' ) );
$is( array(), $run( $late ), 'the choice of the box wins over the defaults' );

// A refusal has the words of the API.
$long = $post( array( 'post_status' => 'publish' ) );
update_post_meta( $long, Share::CHOICE, array( 'on' => true, 'accounts' => array( $account['id'], '0199a1b2-1111-7000-8000-000000000001' ), 'text' => str_repeat( 'a', 2100 ) ) );
$refused = $run( $long );
$is( 'failed', $refused[0]['status'], 'a text that is too long is refused: ' . $refused[0]['error'] );
$is( 'failed', $refused[1]['status'], 'an unknown account is refused: ' . $refused[1]['error'] );

wp_set_current_user( wp_insert_user( array( 'user_login' => "c$tag", 'user_pass' => 'x', 'role' => 'contributor' ) ) );
$save( $draft, array( 'on' => '1', 'accounts' => array( $account['id'] ), 'text' => 'x' ) );
$is( false, wp_next_scheduled( Sharer::EVENT, array( $draft ) ), 'a contributor cannot share' );
WP_CLI::success( 'The plugin works.' );
