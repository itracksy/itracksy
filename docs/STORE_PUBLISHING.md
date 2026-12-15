# Distributing iTracksy (GitHub Releases + Microsoft Store)

There is no separate marketing site. Privacy and terms are served from **GitHub Pages** in this repo (`docs/`). Do not restore any retired website.

## Distribution model

| Channel | Platform | How users get it | Updates | Tracking |
| --- | --- | --- | --- | --- |
| Direct | macOS | GitHub Releases (DMG/ZIP), **Developer ID** signed + notarized | Self-update via GitHub Releases | **Full** automatic window tracking |
| Direct | Windows | GitHub Releases (Squirrel `.Setup.exe`) | Self-update via GitHub Releases | Full |
| Store | Windows | Microsoft Store (MSIX/AppX) | Store only (self-update disabled) | Full (desktop/full-trust) |

There is **no Mac App Store** target.

| Item | Value |
| --- | --- |
| Stack | Electron + Electron Forge (Vite) |
| Bundle ID | `com.itracksy.app` |
| Direct Mac build | `npm run mac-build` / tag release → `.github/workflows/release-macos.yml` |
| Microsoft Store build | `npm run make:msix` / `.github/workflows/store-builds.yml` |
| Privacy URL | https://itracksy.github.io/itracksy/privacy.html |
| Terms URL | https://itracksy.github.io/itracksy/terms.html |

Self-update is disabled only when `VITE_ITRACKSY_DISTRIBUTION=msix` (or `process.windowsStore`).

---

## 0. Enable GitHub Pages (privacy / terms for store listing)

1. Open [itracksy/itracksy Settings → Pages](https://github.com/itracksy/itracksy/settings/pages).
2. Source: **Deploy from a branch**.
3. Branch: `main`, folder: **/docs**.
4. Confirm the privacy and terms URLs above load.
5. Repo About homepage should point at [GitHub Releases](https://github.com/itracksy/itracksy/releases/latest) (not any retired domain).

Use the privacy URL in Partner Center (and anywhere else a privacy policy is required).

---

## 1. macOS direct download — Developer ID + notarization (manual)

Mac is **not** submitted to the App Store. Users download from GitHub Releases.

### Certificates & Apple account

1. Apple Developer Program membership.
2. In Xcode → Settings → Accounts → Manage Certificates, create **Developer ID Application** (for the `.app` / DMG outside the Mac App Store).
3. Export the cert as `.p12` for CI (never commit it).
4. Create an [app-specific password](https://appleid.apple.com) for notarization **or** use an App Store Connect API key (if you later switch tooling). This repo’s Forge config uses **notarytool** with Apple ID + app-specific password + Team ID.

### Local / Forge behavior (already wired)

`forge.config.ts` on `darwin`:

- Signs with `APPLE_SIGNING_IDENTITY` (default prefix `Developer ID Application`)
- Hardened runtime + `entitlements.plist` (Apple Events / scripting targets for browsers, JIT flags for Electron)
- Notarizes with notarytool when all of these are set: `APPLE_ID`, `APPLE_ID_PASSWORD`, `APPLE_TEAM_ID`

```bash
export NODE_ENV=production
export APPLE_SIGNING_IDENTITY="Developer ID Application: Your Name (TEAMID)"
export APPLE_ID="you@example.com"
export APPLE_ID_PASSWORD="app-specific-password"   # not your Apple ID login password
export APPLE_TEAM_ID="XXXXXXXXXX"
npm run mac-build
# or tag a release and let release-macos.yml publish
```

### CI secrets used by `.github/workflows/release-macos.yml`

| Secret name | Purpose |
| --- | --- |
| `BUILD_CERTIFICATE_BASE64` | Base64-encoded Developer ID Application `.p12` |
| `P12_PASSWORD` | Password for that `.p12` |
| `KEYCHAIN_PASSWORD` | Temporary CI keychain password |
| `APPLE_SIGNING_IDENTITY` | Full identity string, e.g. `Developer ID Application: … (TEAMID)` |
| `APPLE_ID` | Apple ID email for notarytool |
| `APPLE_ID_PASSWORD` | App-specific password for notarytool |
| `APPLE_TEAM_ID` | 10-character Team ID |
| `VITE_*` | Existing analytics/logging build env (Axiom / PostHog) |

Never commit certificates, profiles, or passwords.

### Entitlements for full tracking

`entitlements.plist` (direct Mac) includes hardened-runtime-friendly flags and:

- `com.apple.security.automation.apple-events`
- Scripting targets for Safari / Chrome / Firefox / Edge
- Screen-capture / audio-input related keys as present in-tree

Accessibility and Screen Recording still require the user to grant TCC permissions in System Settings (see `docs/MACOS_PERMISSIONS.md`). That is expected for a direct Developer ID app with full tracking.

---

## 2. Microsoft Store — Partner Center (manual)

1. Enroll in [Microsoft Partner Center](https://partner.microsoft.com/dashboard).
2. Reserve the app name (e.g. iTracksy).
3. Open **Product identity** and copy:
   - Identity **Name**
   - **Publisher** (`CN=…`)
   - **Publisher display name**
4. Put values in CI secrets or a local env file based on `store/msix.identity.example.env` (do not commit real Publisher CN if you treat it as sensitive).
5. Store listing: privacy policy URL = GitHub Pages privacy URL; screenshots and description as Partner Center requires.

### Build

```bash
export WINDOWS_STORE_IDENTITY_NAME="…"
export WINDOWS_STORE_PUBLISHER="CN=…"
export WINDOWS_STORE_PUBLISHER_DISPLAY_NAME="…"
# On Windows, also set a throwaway PFX whose Subject matches WINDOWS_STORE_PUBLISHER.
# Without it, MakerAppX runs makecert interactively and hangs on CI / headless shells.
export WINDOWS_STORE_DEV_CERT="C:\\path\\to\\dev.pfx"
export WINDOWS_STORE_DEV_CERT_PASSWORD="…"
npm run make:msix
```

Or run **Actions → Microsoft Store build (MSIX) → Run workflow** (creates a throwaway PFX automatically).

Upload the AppX/MSIX via Partner Center. Microsoft re-signs for Store distribution.

### Secrets (names only)

| Secret name | Purpose |
| --- | --- |
| `WINDOWS_STORE_IDENTITY_NAME` | Package identity Name |
| `WINDOWS_STORE_PUBLISHER` | Publisher `CN=…` |
| `WINDOWS_STORE_PUBLISHER_DISPLAY_NAME` | Publisher display name |
| `WINDOWS_STORE_APPLICATION_ID` | Optional application id |
| `WINDOWS_STORE_PACKAGE_DISPLAY_NAME` | Optional display name |

Direct Windows downloads from GitHub Releases (Squirrel) remain available via the existing `release-windows.yml` / `win-build` path and keep self-update enabled.

---

## 3. Related files

- `forge.config.ts`, `forge.store.ts` — Developer ID Mac + MSIX Windows
- `entitlements.plist` — direct Mac hardened runtime / Apple Events
- `src/config/app-urls.ts`, `src/config/distribution.ts` — URLs + MSIX-only store channel
- `docs/privacy.html`, `docs/terms.html` — GitHub Pages
- `.github/workflows/release-macos.yml` — signed + notarized Mac Releases
- `.github/workflows/store-builds.yml` — MSIX manual dispatch
- `store/msix.identity.example.env` — MSIX identity placeholders
