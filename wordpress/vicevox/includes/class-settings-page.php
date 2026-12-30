<?php
/**
 * Settings > ViceVox.
 *
 * @package ViceVox
 */

namespace ViceVox;

defined( 'ABSPATH' ) || exit;

/**
 * The API key and what a new post starts with.
 */
final class Settings_Page {
	const SLUG  = 'vicevox';
	const GROUP = 'vicevox';

	/**
	 * Adds the hooks.
	 */
	public static function hook(): void {
		add_action( 'admin_menu', array( self::class, 'menu' ) );
		add_action( 'admin_init', array( self::class, 'register' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( dirname( __DIR__ ) . '/vicevox.php' ), array( self::class, 'link' ) );
	}

	/**
	 * Adds the page.
	 */
	public static function menu(): void {
		add_options_page( __( 'ViceVox', 'vicevox' ), __( 'ViceVox', 'vicevox' ), 'manage_options', self::SLUG, array( self::class, 'render' ) );
	}

	/**
	 * Adds a link to the page in the list of plugins.
	 *
	 * @param string[] $links The links.
	 * @return string[]
	 */
	public static function link( array $links ): array {
		$url = admin_url( 'options-general.php?page=' . self::SLUG );
		return array( '<a href="' . esc_url( $url ) . '">' . esc_html__( 'Settings', 'vicevox' ) . '</a>' ) + $links;
	}

	/**
	 * Registers the settings.
	 */
	public static function register(): void {
		register_setting(
			self::GROUP,
			Options::API_KEY,
			array(
				'type'              => 'string',
				'sanitize_callback' => array( self::class, 'clean_key' ),
				'autoload'          => false,
			)
		);
		register_setting(
			self::GROUP,
			Options::DEFAULTS,
			array(
				'type'              => 'array',
				'sanitize_callback' => array( self::class, 'clean_defaults' ),
			)
		);
	}

	/**
	 * Keeps the saved key when the field stays empty, because the page never shows the key.
	 *
	 * @param mixed $value The value of the field.
	 */
	public static function clean_key( $value ): string {
		$value = is_string( $value ) ? trim( $value ) : '';
		$saved = (string) get_option( Options::API_KEY, '' );
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- options.php checked the nonce.
		if ( ! empty( $_POST['vicevox_forget_key'] ) ) {
			delete_transient( Client::ACCOUNTS_CACHE );
			return '';
		}
		if ( '' === $value || $value === $saved ) {
			return $saved;
		}
		if ( 1 !== preg_match( '/^btk1_[\w-]{20,}$/D', $value ) ) {
			add_settings_error( Options::API_KEY, 'vicevox_key', __( 'An API key of ViceVox starts with "btk1_".', 'vicevox' ) );
			return $saved;
		}
		delete_transient( Client::ACCOUNTS_CACHE );
		return $value;
	}

	/**
	 * Cleans the defaults. An image box that is not ticked is not in the form.
	 *
	 * @param mixed $value The values of the form.
	 */
	public static function clean_defaults( $value ): array {
		$value = is_array( $value ) ? $value : array();
		return Options::clean( $value + array( 'image' => '' ) );
	}

	/**
	 * Shows the page.
	 */
	public static function render(): void {
		$has_key  = '' !== Options::api_key();
		$constant = defined( 'VICEVOX_API_KEY' );
		$defaults = Options::defaults();
		$accounts = $has_key ? Client::accounts( true ) : array();
		?>
		<div class="wrap">
			<h1><?php esc_html_e( 'ViceVox', 'vicevox' ); ?></h1>
			<form action="options.php" method="post">
				<?php settings_fields( self::GROUP ); ?>
				<table class="form-table" role="presentation">
					<tr>
						<th scope="row"><label for="vicevox-key"><?php esc_html_e( 'API key', 'vicevox' ); ?></label></th>
						<td>
							<?php if ( $constant ) : ?>
								<p><?php esc_html_e( 'The key comes from VICEVOX_API_KEY in wp-config.php.', 'vicevox' ); ?></p>
							<?php else : ?>
								<input type="password" class="regular-text" id="vicevox-key" name="<?php echo esc_attr( Options::API_KEY ); ?>" value="" autocomplete="off" placeholder="<?php echo esc_attr( $has_key ? __( 'Saved. Enter a new key to replace it.', 'vicevox' ) : 'btk1_...' ); ?>">
								<p class="description">
									<?php
									printf(
										/* translators: %s: the address of ViceVox as a link. */
										esc_html__( 'Open %s, then Developers, and create a key with the scopes content_read, content_write and content_publish.', 'vicevox' ),
										'<a href="https://vicevox.com/app/developers" target="_blank" rel="noopener">vicevox.com</a>'
									);
									?>
								</p>
								<?php if ( $has_key ) : ?>
									<p><label><input type="checkbox" name="vicevox_forget_key" value="1"> <?php esc_html_e( 'Remove the key from this site', 'vicevox' ); ?></label></p>
								<?php endif; ?>
							<?php endif; ?>
							<?php if ( is_wp_error( $accounts ) ) : ?>
								<div class="notice notice-error inline"><p><?php echo esc_html( $accounts->get_error_message() ); ?></p></div>
							<?php endif; ?>
						</td>
					</tr>
					<?php if ( $accounts && ! is_wp_error( $accounts ) ) : ?>
						<tr>
							<th scope="row"><?php esc_html_e( 'New posts', 'vicevox' ); ?></th>
							<td><?php self::fields( Options::DEFAULTS, $defaults, $accounts, __( 'Share each new post', 'vicevox' ) ); ?></td>
						</tr>
					<?php elseif ( $has_key && ! is_wp_error( $accounts ) ) : ?>
						<tr>
							<th scope="row"><?php esc_html_e( 'New posts', 'vicevox' ); ?></th>
							<td><?php esc_html_e( 'The key has no account yet that this plugin can share to. Add one in ViceVox.', 'vicevox' ); ?></td>
						</tr>
					<?php endif; ?>
				</table>
				<?php submit_button(); ?>
			</form>
		</div>
		<?php
	}

	/**
	 * The fields of a share, for the settings and for the box of a post.
	 *
	 * @param string $name     The name of the fields.
	 * @param array  $values   The values.
	 * @param array  $accounts The accounts.
	 * @param string $label    The label of the first box.
	 */
	public static function fields( string $name, array $values, array $accounts, string $label ): void {
		?>
		<p><label><input type="checkbox" name="<?php echo esc_attr( $name ); ?>[on]" value="1" <?php checked( $values['on'] ); ?>> <?php echo esc_html( $label ); ?></label></p>
		<fieldset style="margin: 1em 0">
			<legend class="screen-reader-text"><?php esc_html_e( 'Accounts', 'vicevox' ); ?></legend>
			<?php foreach ( $accounts as $account ) : ?>
				<label style="display: block; margin: 4px 0">
					<input type="checkbox" name="<?php echo esc_attr( $name ); ?>[accounts][]" value="<?php echo esc_attr( $account['id'] ); ?>" <?php checked( in_array( $account['id'], $values['accounts'], true ) ); ?>>
					<?php echo esc_html( "{$account['platform']}: {$account['handle']}" ); ?>
				</label>
			<?php endforeach; ?>
		</fieldset>
		<p>
			<label for="<?php echo esc_attr( $name ); ?>-text"><?php esc_html_e( 'Text', 'vicevox' ); ?></label><br>
			<textarea id="<?php echo esc_attr( $name ); ?>-text" name="<?php echo esc_attr( $name ); ?>[text]" rows="4" class="large-text"><?php echo esc_textarea( $values['text'] ); ?></textarea>
			<span class="description"><?php esc_html_e( '{title}, {excerpt}, {url} and {site} stand for the values of the post.', 'vicevox' ); ?></span>
		</p>
		<p><label><input type="checkbox" name="<?php echo esc_attr( $name ); ?>[image]" value="1" <?php checked( $values['image'] ); ?>> <?php esc_html_e( 'Add the featured image', 'vicevox' ); ?></label></p>
		<?php
	}
}
