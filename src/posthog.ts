import posthog, { DisplaySurveyType } from 'posthog-js'

export { DisplaySurveyType }

const projectKey = import.meta.env.VITE_POSTHOG_PROJECT_KEY as string | undefined
const host = import.meta.env.VITE_POSTHOG_HOST as string | undefined

if (!projectKey || !host) {
  if (import.meta.env.DEV) {
    console.warn('PostHog is not configured in this local environment; analytics and PostHog surveys are disabled here.')
  }
} else {
  posthog.init(projectKey, {
    api_host: host,
    defaults: '2026-08-30',
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    logs: {
      serviceName: 'trustflow-web',
      environment: import.meta.env.MODE,
    },
  })
}

export default posthog
