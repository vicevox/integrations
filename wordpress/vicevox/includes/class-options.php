<?php
/**
 * The settings of the plugin.
 *
 * @package ViceVox
 */

namespace ViceVox;

defined( 'ABSPATH' ) || exit;

/**
 * Reads and cleans the settings.
 */
final class Options {
	const API_KEY  = 'vicevox_api_key';
	const DEFAULTS = 'vicevox_defaults';
	const TEMPLATE = "{title}\n\n{url}";

	/**
	 * The API key: the constant VICEVOX_API_KEY of wp-config.php, else the saved one.
	 */
	public static function api_key(): string {
		return defined( 'VICEVOX_API_KEY' ) ? (string) VICEVOX_API_KEY : (string) get_option( self::API_KEY, '' );
	}

	/**
	 * What a new post starts with.
	 *
	 * @return array{on: bool, accounts: string[], text: string, image: bool}
	 */
	public static function defaults(): array {
		return self::clean( get_option( self::DEFAULTS, array() ) );
	}

	/**
	 * Settings of the right shape, from a form or from the database.
	 *
	 * @param mixed $value The settings.
	 * @return array{on: bool, accounts: string[], text: string, image: bool}
	 */
	public static function clean( $value ): array {
		$value    = is_array( $value ) ? $value : array();
		$accounts = isset( $value['accounts'] ) && is_array( $value['accounts'] ) ? $value['accounts'] : array();
		$text     = isset( $value['text'] ) && is_string( $value['text'] ) ? sanitize_textarea_field( $value['text'] ) : '';
		return array(
			'on'       => ! empty( $value['on'] ),
			'accounts' => array_values( array_unique( array_filter( $accounts, array( self::class, 'is_id' ) ) ) ),
			'text'     => '' === trim( $text ) ? self::TEMPLATE : $text,
			'image'    => ! isset( $value['image'] ) || ! empty( $value['image'] ),
		);
	}

	/**
	 * Whether a value is an ID of ViceVox. IDs go into addresses, so nothing else may pass.
	 *
	 * @param mixed $value The value.
	 */
	public static function is_id( $value ): bool {
		return is_string( $value ) && 1 === preg_match( '/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/D', $value );
	}
}
