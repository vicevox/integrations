<?php
/**
 * What one post shares, and what became of it.
 *
 * @package ViceVox
 */

namespace ViceVox;

use WP_Post;

defined( 'ABSPATH' ) || exit;

/**
 * The choices and the results of a post, in its meta.
 */
final class Share {
	const CHOICE  = '_vicevox_share';
	const RESULTS = '_vicevox_results';
	/** How often the post was shared. It is part of the key that stops a double post. */
	const ROUND = '_vicevox_round';
	/** Set while a person asks for one more share. */
	const AGAIN = '_vicevox_again';

	/**
	 * The choices for a post, or the defaults of the site when nobody chose.
	 *
	 * @param int $post_id The ID of the post.
	 * @return array{on: bool, accounts: string[], text: string, image: bool}
	 */
	public static function choice( int $post_id ): array {
		$saved = get_post_meta( $post_id, self::CHOICE, true );
		return is_array( $saved ) ? Options::clean( $saved ) : Options::defaults();
	}

	/**
	 * The results by account ID.
	 *
	 * @param int $post_id The ID of the post.
	 * @return array<string, array{name: string, status: string, action?: string, url?: string, error?: string, tries?: int}>
	 */
	public static function results( int $post_id ): array {
		$results = get_post_meta( $post_id, self::RESULTS, true );
		return is_array( $results ) ? $results : array();
	}

	/**
	 * The text of the share, with the values of the post.
	 *
	 * @param WP_Post $post The post.
	 * @param string  $text The text with its placeholders.
	 */
	public static function text( WP_Post $post, string $text ): string {
		$plain = static function ( string $html ): string {
			return trim( html_entity_decode( wp_strip_all_tags( $html ), ENT_QUOTES | ENT_HTML5, 'UTF-8' ) );
		};
		// strtr does not look at the values again, so a title that holds "{url}" stays as it is.
		return trim(
			strtr(
				$text,
				array(
					'{title}'   => $plain( get_the_title( $post ) ),
					'{excerpt}' => $plain( get_the_excerpt( $post ) ),
					'{url}'     => (string) get_permalink( $post ),
					'{site}'    => $plain( get_bloginfo( 'name' ) ),
				)
			)
		);
	}
}
