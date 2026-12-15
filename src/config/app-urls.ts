/**
 * Canonical public URLs for iTracksy.
 * Distribution and docs live on GitHub / GitHub Pages — do not point users at any retired domain.
 */
export const GITHUB_REPO = "https://github.com/itracksy/itracksy";
export const GITHUB_RELEASES = `${GITHUB_REPO}/releases`;
export const GITHUB_ISSUES_NEW = `${GITHUB_REPO}/issues/new`;

/** GitHub Pages URLs (enable Pages from the /docs folder in repo settings). */
export const GITHUB_PAGES_BASE = "https://itracksy.github.io/itracksy";
export const PRIVACY_POLICY_URL = `${GITHUB_PAGES_BASE}/privacy.html`;
export const TERMS_URL = `${GITHUB_PAGES_BASE}/terms.html`;

export const APP_URLS = {
  repo: GITHUB_REPO,
  releases: GITHUB_RELEASES,
  feedback: GITHUB_ISSUES_NEW,
  privacy: PRIVACY_POLICY_URL,
  terms: TERMS_URL,
} as const;
