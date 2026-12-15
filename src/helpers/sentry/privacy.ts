/**
 * Scrub activity-tracking content from Sentry payloads.
 * Window titles, URLs, and similar stay on-device — never send them upstream.
 */

const SENSITIVE_KEY =
  /^(title|windowTitle|window_title|url|href|activeUrl|active_url|browserUrl|browser_url|documentPath|document_path|path|filename|fileName|ownerName|owner_name|appOrDomain|app_or_domain|description|detail|query|search)$/i;

const URL_LIKE = /https?:\/\/[^\s"']+/gi;
const FILE_PATH_LIKE = /(?:\/Users\/[^\s"']+|\/home\/[^\s"']+|[A-Za-z]:\\[^\s"']+)/g;

export function scrubString(value: string): string {
  return value.replace(URL_LIKE, "[url]").replace(FILE_PATH_LIKE, "[path]");
}

export function scrubValue(value: unknown, key?: string): unknown {
  if (key && SENSITIVE_KEY.test(key)) {
    return "[redacted]";
  }
  if (typeof value === "string") {
    return scrubString(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubValue(item));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = scrubValue(v, k);
    }
    return out;
  }
  return value;
}

type BreadcrumbLike = {
  message?: string;
  data?: Record<string, unknown>;
  category?: string;
};

type EventLike = {
  message?: string;
  extra?: Record<string, unknown>;
  contexts?: Record<string, unknown>;
  tags?: Record<string, string>;
  breadcrumbs?: BreadcrumbLike[];
  request?: { url?: string; headers?: Record<string, string>; query_string?: unknown };
  exception?: { values?: Array<{ value?: string; type?: string }> };
};

export function scrubBreadcrumb<T extends BreadcrumbLike>(breadcrumb: T): T {
  if (breadcrumb.message) {
    breadcrumb.message = scrubString(breadcrumb.message);
  }
  if (breadcrumb.data) {
    breadcrumb.data = scrubValue(breadcrumb.data) as Record<string, unknown>;
  }
  return breadcrumb;
}

export function scrubEvent<T extends EventLike>(event: T): T {
  if (event.message) {
    event.message = scrubString(event.message);
  }
  if (event.extra) {
    event.extra = scrubValue(event.extra) as Record<string, unknown>;
  }
  if (event.contexts) {
    event.contexts = scrubValue(event.contexts) as Record<string, unknown>;
  }
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map((b) => scrubBreadcrumb({ ...b }));
  }
  if (event.request) {
    if (event.request.url) {
      event.request.url = scrubString(event.request.url);
    }
    if (event.request.query_string) {
      event.request.query_string = "[redacted]";
    }
  }
  if (event.exception?.values) {
    event.exception.values = event.exception.values.map((v) => ({
      ...v,
      value: v.value ? scrubString(v.value) : v.value,
    }));
  }
  return event;
}
