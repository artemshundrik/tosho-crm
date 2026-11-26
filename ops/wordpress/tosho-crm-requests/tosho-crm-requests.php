<?php
/**
 * Plugin Name: ToSho CRM: заявки з форм
 * Description: Передає кожну успішну заявку з Contact Form 7 у CRM ToSho (сервер до сервера).
 * Version: 1.0.0
 * Requires PHP: 7.4
 * Text Domain: tosho-crm-requests
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// ID форм Contact Form 7: 263 англійська, решта українська.
const TOSHO_CRM_FORM_ID_EN = 263;
const TOSHO_CRM_FORM_ID_UK = 128;

const TOSHO_CRM_OPTION_URL = 'tosho_crm_url';
const TOSHO_CRM_OPTION_KEY = 'tosho_crm_key';

/**
 * Перша скалярна величина з опублікованого поля (CF7 може віддати масив).
 */
function tosho_crm_scalar( $value ) {
	if ( is_array( $value ) ) {
		$value = reset( $value );
	}
	return is_scalar( $value ) ? (string) $value : '';
}

function tosho_crm_clamp( $value, $max ) {
	return mb_substr( trim( tosho_crm_scalar( $value ) ), 0, $max );
}

function tosho_crm_lang( $form_id ) {
	if ( (int) $form_id === TOSHO_CRM_FORM_ID_EN ) {
		return 'en';
	}
	if ( (int) $form_id === TOSHO_CRM_FORM_ID_UK ) {
		return 'uk';
	}
	if ( function_exists( 'pll_current_language' ) ) {
		return 'en' === pll_current_language( 'slug' ) ? 'en' : 'uk';
	}
	return 'uk';
}

function tosho_crm_send( $contact_form ) {
	// Лист із форми вже пішов: що б тут не сталось, відповідь відвідувачу ламати не можна.
	try {
		if ( ! class_exists( 'WPCF7_Submission' ) ) {
			return;
		}
		$url = get_option( TOSHO_CRM_OPTION_URL, '' );
		$key = get_option( TOSHO_CRM_OPTION_KEY, '' );
		if ( '' === $url || '' === $key ) {
			return;
		}

		$submission = WPCF7_Submission::get_instance();
		if ( ! $submission ) {
			return;
		}
		$posted = $submission->get_posted_data();

		$email = tosho_crm_clamp( isset( $posted['your-email'] ) ? $posted['your-email'] : '', 200 );
		if ( '' !== $email && ! is_email( $email ) ) {
			$email = '';
		}

		$body = array(
			'submissionId' => wp_generate_uuid4(),
			'name'         => tosho_crm_clamp( isset( $posted['your-name'] ) ? $posted['your-name'] : '', 120 ),
			'phone'        => tosho_crm_clamp( isset( $posted['your-phone'] ) ? $posted['your-phone'] : '', 40 ),
			'email'        => $email,
			'message'      => tosho_crm_clamp( isset( $posted['your-message'] ) ? $posted['your-message'] : '', 5000 ),
			'lang'         => tosho_crm_lang( $contact_form->id() ),
		);

		$json = wp_json_encode( $body );
		if ( false === $json ) {
			error_log( '[tosho-crm] JSON encode failed' );
			return;
		}

		$response = wp_remote_post(
			$url,
			array(
				'timeout' => 5,
				'headers' => array(
					'Content-Type' => 'application/json',
					'x-tosho-key'  => $key,
				),
				'body'    => $json,
			)
		);

		if ( is_wp_error( $response ) ) {
			error_log( '[tosho-crm] request failed: ' . $response->get_error_code() );
			return;
		}
		$code = (int) wp_remote_retrieve_response_code( $response );
		if ( 200 !== $code ) {
			error_log( '[tosho-crm] CRM answered HTTP ' . $code );
		}
	} catch ( \Throwable $e ) {
		error_log( '[tosho-crm] ' . get_class( $e ) );
	}
}
add_action( 'wpcf7_mail_sent', 'tosho_crm_send' );

function tosho_crm_sanitize_url( $input ) {
	$input = trim( (string) $input );
	if ( '' === $input ) {
		return '';
	}
	$clean = esc_url_raw( $input, array( 'https' ) );
	if ( '' === $clean ) {
		add_settings_error( 'tosho_crm', 'tosho_crm_url', 'Адреса має починатися з https://. Попереднє значення збережено.' );
		return get_option( TOSHO_CRM_OPTION_URL, '' );
	}
	return $clean;
}

function tosho_crm_sanitize_key( $input ) {
	// Лише обрізати пробіли: sanitize_text_field псує %xx у ключі, тому ключ має бути hex.
	$input = trim( (string) $input );
	if ( '' === $input ) {
		return get_option( TOSHO_CRM_OPTION_KEY, '' );
	}
	return $input;
}

function tosho_crm_register_settings() {
	register_setting(
		'tosho_crm',
		TOSHO_CRM_OPTION_URL,
		array(
			'type'              => 'string',
			'sanitize_callback' => 'tosho_crm_sanitize_url',
			'default'           => '',
		)
	);
	register_setting(
		'tosho_crm',
		TOSHO_CRM_OPTION_KEY,
		array(
			'type'              => 'string',
			'sanitize_callback' => 'tosho_crm_sanitize_key',
			'default'           => '',
		)
	);
}
add_action( 'admin_init', 'tosho_crm_register_settings' );

function tosho_crm_add_menu() {
	add_options_page(
		'ToSho CRM',
		'ToSho CRM',
		'manage_options',
		'tosho-crm',
		'tosho_crm_render_page'
	);
}
add_action( 'admin_menu', 'tosho_crm_add_menu' );

function tosho_crm_render_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	$has_key = '' !== get_option( TOSHO_CRM_OPTION_KEY, '' );
	?>
	<div class="wrap">
		<h1>ToSho CRM</h1>
		<form method="post" action="options.php">
			<?php settings_fields( 'tosho_crm' ); ?>
			<table class="form-table" role="presentation">
				<tr>
					<th scope="row"><label for="tosho_crm_url">Адреса функції CRM</label></th>
					<td>
						<input type="url" id="tosho_crm_url" name="<?php echo esc_attr( TOSHO_CRM_OPTION_URL ); ?>" value="<?php echo esc_attr( get_option( TOSHO_CRM_OPTION_URL, '' ) ); ?>" class="regular-text" />
						<p class="description">Повна адреса функції website-requests.</p>
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="tosho_crm_key">Ключ</label></th>
					<td>
						<input type="password" id="tosho_crm_key" name="<?php echo esc_attr( TOSHO_CRM_OPTION_KEY ); ?>" value="" autocomplete="new-password" class="regular-text" />
						<p class="description"><?php echo $has_key ? 'Ключ збережено. Лишіть порожнім, щоб не змінювати.' : 'Ключ ще не задано.'; ?></p>
					</td>
				</tr>
			</table>
			<?php submit_button(); ?>
		</form>
	</div>
	<?php
}

function tosho_crm_uninstall() {
	delete_option( TOSHO_CRM_OPTION_URL );
	delete_option( TOSHO_CRM_OPTION_KEY );
}
register_uninstall_hook( __FILE__, 'tosho_crm_uninstall' );
