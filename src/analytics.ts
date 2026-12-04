import posthog from './posthog';

const CONSENT_KEY = 'trustflow-demo-analytics-consent-v2';
type DemoMetricEvent =
  | 'demo_view_opened'
  | 'demo_control_clicked'
  | 'analytics_consent_accepted'
  | 'stop_switch_confirmation_opened'
  | 'stop_switch_activation_started'
  | 'stop_switch_activation_completed'
  | 'stop_switch_deactivation_started'
  | 'stop_switch_deactivation_completed'
  | 'stop_switch_blocked_transaction'
  | 'payment_settings_opened'
  | 'payment_control_changed'
  | 'demo_transaction_submitted'
  | 'demo_transaction_resolved'
  | 'demo_transaction_failed'
  | 'tpm_phone_opened'
  | 'trusted_person_configuration_started'
  | 'trusted_person_configuration_completed'
  | 'tpm_trusted_person_invitation_created'
  | 'tpm_trusted_person_invitation_accepted'
  | 'tpm_trusted_person_invitation_declined'
  | 'tpm_trusted_person_removed'
  | 'tpm_activation_started'
  | 'tpm_activation_blocked'
  | 'tpm_activation_failed'
  | 'tpm_configuration_validation_failed'
  | 'tpm_activation_request_accepted'
  | 'tpm_cooling_period_completed'
  | 'tpm_deactivation_started'
  | 'tpm_deactivation_completed'
  | 'tpm_approval_request_created'
  | 'tpm_notification_generated'
  | 'tpm_notification_opened'
  | 'tpm_approval_opened'
  | 'tpm_guidance_viewed'
  | 'tpm_approval_response_recorded'
  | 'tpm_approval_response_failed'
  | 'tpm_response_recorded'
  | 'tpm_approval_request_expired'
  | 'tpm_request_expired'
  | 'tpm_approval_request_cancelled'
  | 'feedback_submitted';

export function isPostHogConfigured() {
  return Boolean(import.meta.env.VITE_POSTHOG_PROJECT_KEY && import.meta.env.VITE_POSTHOG_HOST);
}

export function getAnalyticsConsent(): 'accepted' | 'declined' | null {
  const value = localStorage.getItem(CONSENT_KEY);
  return value === 'accepted' || value === 'declined' ? value : null;
}

if (isPostHogConfigured() && getAnalyticsConsent() !== 'accepted') posthog.opt_out_capturing();

export function setAnalyticsConsent(value: 'accepted' | 'declined') {
  localStorage.setItem(CONSENT_KEY, value);
  if (!isPostHogConfigured()) return;
  if (value === 'accepted') posthog.opt_in_capturing();
  else posthog.opt_out_capturing();
}

export function captureDemoEvent(event: DemoMetricEvent, properties: Record<string, string | number | boolean> = {}) {
  if (!isPostHogConfigured() || getAnalyticsConsent() !== 'accepted') return;
  posthog.capture(event, { $process_person_profile: false, $geoip_disable: true, ...properties });
}

const canLogToPostHog = () => isPostHogConfigured() && getAnalyticsConsent() === 'accepted';

export const trustflowLogger = {
  info(message: string, attributes: Record<string, string | number | boolean>) {
    if (!canLogToPostHog()) return;
    posthog.logger.info(message, attributes);
  },
  warn(message: string, attributes: Record<string, string | number | boolean>) {
    if (!canLogToPostHog()) return;
    posthog.logger.warn(message, attributes);
  },
};
