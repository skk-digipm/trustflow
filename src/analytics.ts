import posthog from './posthog';

const CONSENT_KEY = 'trustflow-demo-analytics-consent';
type DemoMetricEvent =
  | 'stop_switch_activation_started'
  | 'stop_switch_activation_completed'
  | 'stop_switch_deactivation_started'
  | 'stop_switch_deactivation_completed'
  | 'trusted_person_configuration_started'
  | 'trusted_person_configuration_completed'
  | 'tpm_activation_started'
  | 'tpm_activation_request_accepted'
  | 'tpm_deactivation_started'
  | 'tpm_deactivation_completed'
  | 'tpm_approval_request_created'
  | 'tpm_approval_response_recorded'
  | 'tpm_approval_request_expired'
  | 'feedback_submitted';

export function isPostHogConfigured() {
  return Boolean(import.meta.env.VITE_POSTHOG_PROJECT_KEY && import.meta.env.VITE_POSTHOG_HOST);
}

export function getAnalyticsConsent(): 'accepted' | 'declined' | null {
  const value = localStorage.getItem(CONSENT_KEY);
  return value === 'accepted' || value === 'declined' ? value : null;
}

if (isPostHogConfigured() && getAnalyticsConsent() !== 'accepted') {
  posthog.opt_out_capturing();
}

export function setAnalyticsConsent(value: 'accepted' | 'declined') {
  localStorage.setItem(CONSENT_KEY, value);
  if (!isPostHogConfigured()) return;

  if (value === 'accepted') posthog.opt_in_capturing();
  else posthog.opt_out_capturing();
}

export function captureDemoEvent(event: DemoMetricEvent, properties: Record<string, string | number | boolean> = {}) {
  if (!isPostHogConfigured() || getAnalyticsConsent() !== 'accepted') return;

  posthog.capture(event, properties);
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
