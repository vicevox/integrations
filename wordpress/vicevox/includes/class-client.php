<?php
/**
 * The ViceVox REST API: https://vicevox.com/docs.
 *
 * @package ViceVox
 */

namespace ViceVox;

use WP_Error;

defined( 'ABSPATH' ) || exit;

/**
 * Sends requests to api.vicevox.com, and to the storage address that it gives for an upload.
 */
final class Client {
	const API_URL           = 'https://api.vicevox.com';
	const TIMEOUT           = 20;
	const UPLOAD_TIMEOUT    = 60;
	const MEDIA_TRIES       = 20;
	const ACCOUNTS_CACHE    = 'vicevox_accounts';
	const ACCOUNTS_LIFETIME = 10 * MINUTE_IN_SECONDS;

	/**
	 * The platforms where a post needs only a text, and whether it can have an image. The others need a title, a
	 * community or a video, which this plugin does not ask for.
	 */
	const PLATFORMS = array(
		'x'              => true,
		'instagram'      => true,
		'facebook'       => true,
		'linkedin'       => true,
		'threads'        => true,
		'bluesky'        => true,
		'mastodon'       => true,
		'youtube'        => true,
		'substack'       => true,
		'vk'             => true,
		'tumblr'         => true,
		'line'           => true,
		'googlebusiness' => true,
		'quora'          => false,
		'mewe'           => false,
		'nostr'          => false,
		'farcaster'      => false,
		'sandbox'        => true,
	);

	/**
	 * The accounts that the key can use and that this plugin can share to, by their ID.
	 *
	 * @param bool $fresh Whether to skip the cache.
	 * @return array<string, array{id: string, platform: string, handle: string, workspace: string}>|WP_Error
	 */
	public static function accounts( bool $fresh = false ) {
		$cached = $fresh ? false : get_transient( self::ACCOUNTS_CACHE );
		if ( is_array( $cached ) ) {
			return $cached;
		}
		$workspaces = self::send( 'GET', '/v1/agency/workspaces' );
		if ( is_wp_error( $workspaces ) ) {
			return $workspaces;
		}
		$accounts = array();
		foreach ( $workspaces as $workspace ) {
			$list = self::send( 'GET', "/v1/workspaces/{$workspace['id']}/accounts" );
			if ( is_wp_error( $list ) ) {
				return $list;
			}
			foreach ( $list['accounts'] as $account ) {
				if ( ! isset( self::PLATFORMS[ $account['platform'] ] ) ) {
					continue;
				}
				$accounts[ $account['id'] ] = array(
					'id'        => $account['id'],
					'platform'  => $account['platform'],
					'handle'    => (string) ( $account['handle'] ?? $account['label'] ),
					'workspace' => $workspace['id'],
				);
			}
		}
		set_transient( self::ACCOUNTS_CACHE, $accounts, self::ACCOUNTS_LIFETIME );
		return $accounts;
	}

	/**
	 * Starts a post of an account. The same key gives the same post, so a second try does not post twice.
	 *
	 * @param string $account The ID of the account.
	 * @param array  $body    The text and the media.
	 * @param string $key     The idempotency key.
	 * @return array|WP_Error The action.
	 */
	public static function post( string $account, array $body, string $key ) {
		return self::send( 'POST', "/v1/accounts/$account/actions", array( 'type' => 'post' ) + $body, array( 'Idempotency-Key' => $key ) );
	}

	/**
	 * The state of an action.
	 *
	 * @param string $action The ID of the action.
	 * @return array|WP_Error
	 */
	public static function action( string $action ) {
		return self::send( 'GET', "/v1/actions/$action" );
	}

	/**
	 * Puts an image of the site in the media library of a workspace.
	 *
	 * @param string $workspace  The ID of the workspace.
	 * @param int    $attachment The ID of the attachment.
	 * @return string|WP_Error The ID of the media.
	 */
	public static function upload( string $workspace, int $attachment ) {
		$file = get_attached_file( $attachment );
		$size = image_get_intermediate_size( $attachment, 'large' );
		if ( $file && $size && ! empty( $size['file'] ) && file_exists( dirname( $file ) . '/' . $size['file'] ) ) {
			$file = dirname( $file ) . '/' . $size['file'];
		}
		// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- A file of this site.
		$bytes = $file && is_readable( $file ) ? file_get_contents( $file ) : false;
		if ( false === $bytes ) {
			return new WP_Error( 'vicevox_file', __( 'The featured image has no file on this server.', 'vicevox' ) );
		}
		$library = "/v1/workspaces/$workspace/media";
		$alt     = trim( (string) get_post_meta( $attachment, '_wp_attachment_image_alt', true ) );
		$intent  = self::send(
			'POST',
			$library,
			array(
				'filename'        => wp_basename( $file ),
				'mime_type'       => (string) wp_check_filetype( $file )['type'],
				'bytes'           => strlen( $bytes ),
				'checksum_sha256' => hash( 'sha256', $bytes ),
			) + ( '' === $alt ? array() : array( 'alt_text' => $alt ) )
		);
		if ( is_wp_error( $intent ) ) {
			return $intent;
		}
		$done = self::store( $intent, $bytes );
		if ( is_wp_error( $done ) ) {
			return $done;
		}
		$id = $intent['asset']['id'];
		for ( $try = 0; $try < self::MEDIA_TRIES; $try++ ) {
			$asset = self::send( 'GET', "$library/$id" );
			if ( is_wp_error( $asset ) ) {
				return $asset;
			}
			if ( 'ready' === $asset['status'] ) {
				return $id;
			}
			if ( 'failed' === $asset['status'] ) {
				break;
			}
			sleep( 1 );
		}
		return new WP_Error( 'vicevox_media', __( 'ViceVox could not use the featured image.', 'vicevox' ) );
	}

	/**
	 * Sends the bytes to the storage, or brings back a copy that is in the trash.
	 *
	 * @param array  $intent The answer to the request for an upload.
	 * @param string $bytes  The file.
	 * @return true|WP_Error
	 */
	private static function store( array $intent, string $bytes ) {
		if ( 'already_present' === $intent['outcome'] ) {
			$restore = $intent['duplicate']['restore_url'] ?? '';
			$answer  = $restore ? self::send( 'POST', $restore ) : true;
			return is_wp_error( $answer ) ? $answer : true;
		}
		// The storage takes no API key, so this request does not have the header.
		$stored = wp_safe_remote_request(
			$intent['upload_url'],
			array(
				'method'  => 'PUT',
				'headers' => $intent['required_headers'],
				'body'    => $bytes,
				'timeout' => self::UPLOAD_TIMEOUT,
			)
		);
		if ( is_wp_error( $stored ) ) {
			return $stored;
		}
		if ( 2 !== intdiv( (int) wp_remote_retrieve_response_code( $stored ), 100 ) ) {
			return new WP_Error( 'vicevox_storage', __( 'The upload of the featured image failed.', 'vicevox' ) );
		}
		$answer = self::send( 'POST', $intent['finalize_url'] );
		return is_wp_error( $answer ) ? $answer : true;
	}

	/**
	 * One request. An error has the words of the API and never the key. The error data says whether a
	 * later try can help.
	 *
	 * @param string     $method  The method.
	 * @param string     $path    The path.
	 * @param array|null $body    The body.
	 * @param array      $headers More headers.
	 * @return array|WP_Error
	 */
	private static function send( string $method, string $path, ?array $body = null, array $headers = array() ) {
		$key = Options::api_key();
		if ( '' === $key ) {
			return new WP_Error( 'vicevox_no_key', __( 'Add your ViceVox API key under Settings > ViceVox.', 'vicevox' ), array( 'retry' => false ) );
		}
		$response = wp_remote_request(
			self::API_URL . $path,
			array(
				'method'      => $method,
				'headers'     => $headers + array(
					'Authorization' => 'Bearer ' . $key,
					'Content-Type'  => 'application/json',
				),
				'body'        => null === $body ? null : wp_json_encode( $body ),
				'timeout'     => self::TIMEOUT,
				'redirection' => 0,
			)
		);
		if ( is_wp_error( $response ) ) {
			return new WP_Error( 'vicevox_no_answer', __( 'ViceVox did not answer.', 'vicevox' ), array( 'retry' => true ) );
		}
		$status = (int) wp_remote_retrieve_response_code( $response );
		$answer = json_decode( wp_remote_retrieve_body( $response ), true );
		if ( 2 === intdiv( $status, 100 ) ) {
			return is_array( $answer ) ? $answer : array();
		}
		$detail = is_array( $answer ) ? ( $answer['detail'] ?? $answer['title'] ?? '' ) : '';
		if ( ! is_string( $detail ) || '' === $detail ) {
			/* translators: %d: an HTTP status, such as 502. */
			$detail = sprintf( __( 'ViceVox answered with the status %d.', 'vicevox' ), $status );
		}
		return new WP_Error( 'vicevox_refused', $detail, array( 'retry' => $status >= 500 ) );
	}
}
