<?php
/**
 * The box next to a post, in the block editor and in the classic editor.
 *
 * @package ViceVox
 */

namespace ViceVox;

use WP_Post;

defined( 'ABSPATH' ) || exit;

/**
 * Shows the choices and the results of a post.
 */
final class Share_Box {
	const FIELD = 'vicevox_share';
	const NONCE = 'vicevox_share_nonce';

	/**
	 * Adds the hooks.
	 */
	public static function hook(): void {
		add_action( 'add_meta_boxes', array( self::class, 'add' ) );
		add_action( 'save_post', array( self::class, 'save' ) );
	}

	/**
	 * Adds the box to the posts that a user may publish.
	 *
	 * @param string $type The post type.
	 */
	public static function add( $type ): void {
		if ( Sharer::is_shared_type( $type ) && self::may_share( $type ) ) {
			add_meta_box( 'vicevox', __( 'Share on social media', 'vicevox' ), array( self::class, 'render' ), $type, 'side' );
		}
	}

	/**
	 * Whether the user may publish posts of a type.
	 *
	 * @param string $type The post type.
	 */
	private static function may_share( string $type ): bool {
		$object = get_post_type_object( $type );
		return $object && current_user_can( $object->cap->publish_posts );
	}

	/**
	 * Shows the box.
	 *
	 * @param WP_Post $post The post.
	 */
	public static function render( WP_Post $post ): void {
		$accounts = '' === Options::api_key() ? array() : Client::accounts();
		if ( is_wp_error( $accounts ) ) {
			echo '<p>' . esc_html( $accounts->get_error_message() ) . '</p>';
			return;
		}
		if ( ! $accounts ) {
			echo '<p>' . esc_html__( 'Add an API key and an account first.', 'vicevox' ) . '</p>';
			if ( current_user_can( 'manage_options' ) ) {
				echo '<p><a href="' . esc_url( admin_url( 'options-general.php?page=' . Settings_Page::SLUG ) ) . '">' . esc_html__( 'Settings', 'vicevox' ) . '</a></p>';
			}
			return;
		}
		wp_nonce_field( self::NONCE, self::NONCE );
		self::results( Share::results( $post->ID ) );
		$is_shared = (bool) get_post_meta( $post->ID, Share::ROUND, true );
		$choice    = Share::choice( $post->ID );
		if ( 'publish' === $post->post_status ) {
			$choice['on'] = false;
			$label        = $is_shared ? __( 'Share it again when I save', 'vicevox' ) : __( 'Share it when I save', 'vicevox' );
		} else {
			$label = __( 'Share it when it is published', 'vicevox' );
		}
		Settings_Page::fields( self::FIELD, $choice, $accounts, $label );
		echo '<p class="description">' . esc_html__( 'It goes out about a minute later.', 'vicevox' ) . '</p>';
	}

	/**
	 * Shows what became of the last share.
	 *
	 * @param array $results The results.
	 */
	private static function results( array $results ): void {
		if ( ! $results ) {
			return;
		}
		echo '<ul>';
		foreach ( $results as $result ) {
			echo '<li><strong>' . esc_html( $result['name'] ) . '</strong><br>';
			if ( ! empty( $result['url'] ) ) {
				echo '<a href="' . esc_url( $result['url'] ) . '" target="_blank" rel="noopener">' . esc_html__( 'Open the post', 'vicevox' ) . '</a>';
			} else {
				echo esc_html( self::state( $result ) );
			}
			echo '</li>';
		}
		echo '</ul>';
	}

	/**
	 * The state of an account in words.
	 *
	 * @param array $result The result.
	 */
	private static function state( array $result ): string {
		switch ( $result['status'] ) {
			case 'needs_approval':
				return __( 'Waits for approval in ViceVox', 'vicevox' );
			case 'needs_input':
				/* translators: %s: what the platform asks for. */
				return sprintf( __( 'Needs a step of the owner: %s', 'vicevox' ), $result['error'] ?? '' );
			case 'succeeded':
				return __( 'Posted', 'vicevox' );
			case 'waiting':
			case 'queued':
			case 'running':
				return __( 'On its way', 'vicevox' );
			default:
				/* translators: %s: the reason. */
				return sprintf( __( 'Not posted: %s', 'vicevox' ), $result['error'] ?? $result['status'] );
		}
	}

	/**
	 * Saves the choices.
	 *
	 * @param int $post_id The ID of the post.
	 */
	public static function save( $post_id ): void {
		$nonce = isset( $_POST[ self::NONCE ] ) ? sanitize_text_field( wp_unslash( $_POST[ self::NONCE ] ) ) : '';
		if ( ! wp_verify_nonce( $nonce, self::NONCE ) || wp_is_post_revision( $post_id ) || wp_is_post_autosave( $post_id ) ) {
			return;
		}
		$type = (string) get_post_type( $post_id );
		if ( ! Sharer::is_shared_type( $type ) || ! self::may_share( $type ) || ! current_user_can( 'edit_post', $post_id ) ) {
			return;
		}
		// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- Options::clean() does it.
		$values = isset( $_POST[ self::FIELD ] ) && is_array( $_POST[ self::FIELD ] ) ? wp_unslash( $_POST[ self::FIELD ] ) : array();
		$choice = Options::clean( $values + array( 'image' => '' ) );
		update_post_meta( $post_id, Share::CHOICE, $choice );

		// A post that is public already goes out only when the person asks for it.
		$is_new = wp_next_scheduled( Sharer::EVENT, array( (int) $post_id ) ) && ! get_post_meta( $post_id, Share::ROUND, true );
		if ( $choice['on'] && 'publish' === get_post_status( $post_id ) && ! $is_new ) {
			Sharer::share_again( (int) $post_id );
		}
	}
}
