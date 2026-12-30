<?php
/**
 * Shares a post after it is published.
 *
 * @package ViceVox
 */

namespace ViceVox;

use WP_Error;
use WP_Post;

defined( 'ABSPATH' ) || exit;

/**
 * Runs in WP-Cron, so that publishing never waits for another server.
 */
final class Sharer {
	const EVENT = 'vicevox_share_post';
	/**
	 * The block editor publishes the post first and saves the choices of the box after it. The wait also gives a
	 * person the time to correct a mistake.
	 */
	const DELAY     = MINUTE_IN_SECONDS;
	const MAX_TRIES = 30;
	/** The states of an account that need another look. */
	const OPEN = array( 'waiting', 'queued', 'running' );

	/**
	 * Adds the hooks.
	 */
	public static function hook(): void {
		add_action( 'transition_post_status', array( self::class, 'on_status' ), 10, 3 );
		add_action( self::EVENT, array( self::class, 'run' ) );
	}

	/**
	 * Plans the share when a post becomes public for the first time.
	 *
	 * @param string  $new_status The new status.
	 * @param string  $old_status The status before.
	 * @param WP_Post $post       The post.
	 */
	public static function on_status( $new_status, $old_status, $post ): void {
		if ( 'publish' !== $new_status || 'publish' === $old_status || ! self::is_shared_type( $post->post_type ) ) {
			return;
		}
		// An import or a restored revision must not post old articles.
		if ( ( defined( 'WP_IMPORTING' ) && WP_IMPORTING ) || get_post_meta( $post->ID, Share::ROUND, true ) ) {
			return;
		}
		self::schedule( $post->ID );
	}

	/**
	 * Whether posts of a type have the box.
	 *
	 * @param string $type The post type.
	 */
	public static function is_shared_type( string $type ): bool {
		/**
		 * Filters the post types that the plugin shares.
		 *
		 * @param string[] $types The post types.
		 */
		$types = apply_filters( 'vicevox_post_types', array( 'post' ) );
		return in_array( $type, (array) $types, true );
	}

	/**
	 * Plans the next look at a post.
	 *
	 * @param int $post_id The ID of the post.
	 */
	public static function schedule( int $post_id ): void {
		if ( ! wp_next_scheduled( self::EVENT, array( $post_id ) ) ) {
			wp_schedule_single_event( time() + self::DELAY, self::EVENT, array( $post_id ) );
		}
	}

	/**
	 * Removes the planned looks when the plugin goes off.
	 */
	public static function unschedule(): void {
		wp_unschedule_hook( self::EVENT );
	}

	/**
	 * Starts the posts of a share, or reads what became of them.
	 *
	 * @param int $post_id The ID of the post.
	 */
	public static function run( $post_id ): void {
		$post = get_post( (int) $post_id );
		if ( ! $post || 'publish' !== $post->post_status || '' !== $post->post_password ) {
			return;
		}
		$results = Share::results( $post->ID );
		$round   = (int) get_post_meta( $post->ID, Share::ROUND, true );
		if ( ! $round || get_post_meta( $post->ID, Share::AGAIN, true ) ) {
			$results = self::begin( $post, $round );
		}
		$results = self::advance( $post, $results );
		update_post_meta( $post->ID, Share::RESULTS, $results );
		if ( array_intersect( self::OPEN, array_column( $results, 'status' ) ) ) {
			self::schedule( $post->ID );
		}
	}

	/**
	 * Asks for one more share of a post that was shared before.
	 *
	 * @param int $post_id The ID of the post.
	 */
	public static function share_again( int $post_id ): void {
		update_post_meta( $post_id, Share::AGAIN, '1' );
		self::schedule( $post_id );
	}

	/**
	 * The first results of a share: each chosen account waits.
	 *
	 * @param WP_Post $post  The post.
	 * @param int     $round How often the post was shared before.
	 * @return array
	 */
	private static function begin( WP_Post $post, int $round ): array {
		delete_post_meta( $post->ID, Share::AGAIN );
		$choice = Share::choice( $post->ID );
		if ( ! $choice['on'] || ! $choice['accounts'] ) {
			return array();
		}
		update_post_meta( $post->ID, Share::ROUND, $round + 1 );
		return array_fill_keys(
			$choice['accounts'],
			array(
				'name'   => '',
				'status' => 'waiting',
				'tries'  => 0,
			)
		);
	}

	/**
	 * Takes each open account one step further.
	 *
	 * @param WP_Post $post    The post.
	 * @param array   $results The results so far.
	 * @return array
	 */
	private static function advance( WP_Post $post, array $results ): array {
		if ( ! array_intersect( self::OPEN, array_column( $results, 'status' ) ) ) {
			return $results;
		}
		$accounts = Client::accounts();
		$media    = array();
		foreach ( $results as $id => $result ) {
			if ( ! in_array( $result['status'], self::OPEN, true ) ) {
				continue;
			}
			$account = is_wp_error( $accounts ) ? $accounts : ( $accounts[ $id ] ?? new WP_Error( 'vicevox_account', __( 'The API key cannot use this account any more.', 'vicevox' ), array( 'retry' => false ) ) );
			if ( ! is_wp_error( $account ) ) {
				$result['name'] = "{$account['platform']}: {$account['handle']}";
			}
			$action         = self::step( $post, $result, $account, $media );
			$results[ $id ] = self::result( $result, $action );
		}
		return $results;
	}

	/**
	 * Starts the post of an account, or reads its action.
	 *
	 * @param WP_Post        $post    The post.
	 * @param array          $result  The result so far.
	 * @param array|WP_Error $account The account.
	 * @param array          $media   The uploaded image by workspace.
	 * @return array|WP_Error The action.
	 */
	private static function step( WP_Post $post, array $result, $account, array &$media ) {
		if ( ! empty( $result['action'] ) ) {
			return Client::action( $result['action'] );
		}
		if ( is_wp_error( $account ) ) {
			return $account;
		}
		$choice = Share::choice( $post->ID );
		$body   = array( 'text' => Share::text( $post, $choice['text'] ) );
		$image  = $choice['image'] && Client::PLATFORMS[ $account['platform'] ] ? (int) get_post_thumbnail_id( $post ) : 0;
		if ( $image ) {
			$workspace           = $account['workspace'];
			$media[ $workspace ] = $media[ $workspace ] ?? Client::upload( $workspace, $image );
			if ( is_wp_error( $media[ $workspace ] ) ) {
				return $media[ $workspace ];
			}
			$body['media'] = array( $media[ $workspace ] );
		}
		$round = (int) get_post_meta( $post->ID, Share::ROUND, true );
		$key   = 'wp-' . hash( 'sha256', implode( '|', array( home_url(), $post->ID, $post->post_date_gmt, $account['id'], $round ) ) );
		return Client::post( $account['id'], $body, $key );
	}

	/**
	 * The new result of an account.
	 *
	 * @param array          $result The result so far.
	 * @param array|WP_Error $action The action, or why there is none.
	 * @return array
	 */
	private static function result( array $result, $action ): array {
		$result['tries'] = ( $result['tries'] ?? 0 ) + 1;
		if ( is_wp_error( $action ) ) {
			$again            = ! empty( $action->get_error_data()['retry'] ) && $result['tries'] < self::MAX_TRIES;
			$result['status'] = $again ? $result['status'] : 'failed';
			$result['error']  = $action->get_error_message();
			return $result;
		}
		$result['action'] = $action['id'];
		$result['status'] = $action['status'];
		$result['url']    = (string) ( $action['result']['url'] ?? '' );
		$result['error']  = (string) ( $action['error']['message'] ?? $action['challenge']['message'] ?? '' );
		if ( in_array( $result['status'], self::OPEN, true ) && $result['tries'] >= self::MAX_TRIES ) {
			$result['status'] = 'failed';
			$result['error']  = __( 'The post was not live in time. Look at it in ViceVox.', 'vicevox' );
		}
		return $result;
	}
}
