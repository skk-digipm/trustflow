import posthog from 'posthog-js'

const projectKey = import.meta.env.VITE_POSTHOG_PROJECT_KEY as string | undefined
const host = import.meta.env.VITE_POSTHOG_HOST as string | undefined

if (!projectKey || !host) {
  if (import.meta.env.DEV) {
    const variable = projectKey ? 'VITE_POSTHOG_HOST' : 'VITE_POSTHOG_PROJECT_KEY'
    throw new Error(`${variable} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${variable} is configured`)
  }
} else {
  posthog.init(projectKey, {
    api_host: host,
    defaults: '2026-08-30',
    capture_exceptions: {
      capture_unhandled_errors: true,
      capture_unhandled_rejections: true,
      capture_console_errors: false,
    },
    logs: {
      serviceName: 'trustflow-web',
      environment: import.meta.env.MODE,
    },
  })
}

export default posthog
