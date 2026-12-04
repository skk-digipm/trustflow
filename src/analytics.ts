const CONSENT_KEY = 'trustflow-demo-analytics-consent';
const DISTINCT_ID_KEY = 'trustflow-demo-analytics-id';
type DemoMetricEvent =
  | 'stop switch activation started'
  | 'stop switch activation completed'
  | 'stop switch deactivation started'
  | 'stop switch deactivation completed'
  | 'TPM enrolment started'
  | 'TPM enrolment completed'
  | 'TPM activation started'
  | 'TPM activation request accepted'
  | 'TPM deactivation started'
  | 'TPM deactivation completed'
  | 'TPM approval request created'
  | 'TPM response recorded'
  | 'TPM request expired';

export function isPostHogConfigured() {
  return Boolean(import.meta.env.VITE_POSTHOG_PROJECT_KEY);
}

export function getAnalyticsConsent(): 'accepted' | 'declined' | null {
  const value = localStorage.getItem(CONSENT_KEY);
  return value === 'accepted' || value === 'declined' ? value : null;
}

export function setAnalyticsConsent(value: 'accepted' | 'declined') {
  localStorage.setItem(CONSENT_KEY, value);
}

export function captureDemoEvent(event: DemoMetricEvent, properties: Record<string, string | number | boolean> = {}) {
  const token = import.meta.env.VITE_POSTHOG_PROJECT_KEY as string | undefined;
  if (!token || getAnalyticsConsent() !== 'accepted') return;

  let distinctId = localStorage.getItem(DISTINCT_ID_KEY);
  if (!distinctId) {
    distinctId = crypto.randomUUID();
    localStorage.setItem(DISTINCT_ID_KEY, distinctId);
  }

  const host = (import.meta.env.VITE_POSTHOG_HOST as string | undefined || 'https://us.i.posthog.com').replace(/\/$/, '');
  void fetch(host + '/i/v0/e/', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      api_key: token,
      event,
      distinct_id: distinctId,
      timestamp: new Date().toISOString(),
      properties: { $process_person_profile: false, ...properties },
    }),
    keepalive: true,
  }).catch(() => undefined);
}
