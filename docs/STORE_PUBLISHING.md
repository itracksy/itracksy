# Distributing iTracksy (GitHub Releases + Mac App Store + Microsoft Store)

The former `itracksy.com` / `itracksy-web` site must **not** be restored. Privacy and terms are served from **GitHub Pages** in this repo (`docs/`).

## Distribution model

| Channel | Platform | How users get it | Updates | Tracking |
| --- | --- | --- | --- | --- |
| Direct | macOS | GitHub Releases (DMG/ZIP), **Developer ID** signed + notarized | Self-update via GitHub Releases | **Full** automatic window / URL tracking |
| Store | macOS | **Mac App Store** (sandboxed `.pkg`) | Store only (self-update disabled) | **As complete as App Sandbox allows** (see below); Apple may reject |
| Direct | Windows | GitHub Releases (Squirrel `.Setup.exe`) | Self-update via GitHub Releases | Full |
| Store | Windows | Microsoft Store (MSIX/AppX) | Store only (self-update disabled) | Full (desktop/full-trust) |

The Developer ID direct-download Mac build stays as it is. The MAS target is an **additional** channel (decision 2026-12-16: submit with full-as-sandbox-allows tracking even if Apple may reject).

| Item | Value |
| --- | --- |
| Stack | Electron + Electron Forge (Vite) |
| Bundle ID | `com.itracksy.app` (fallback `com.itracksy.app.mas` via `MAS_BUNDLE_ID` if the App ID conflicts) |
| Direct Mac build | `npm run mac-build` / tag release → `.github/workflows/release-macos.yml` |
| Mac App Store build | `npm run make:mas` → `@electron-forge/maker-pkg` (`--platform=mas`) |
| Microsoft Store build | `npm run make:msix` / `.github/workflows/store-builds.yml` |
| Privacy URL | https://itracksy.github.io/itracksy/privacy.html |
| Terms URL | https://itracksy.github.io/itracksy/terms.html |

Self-update is disabled when `VITE_ITRACKSY_DISTRIBUTION` is `mas` or `msix` (or `process.mas` / `process.windowsStore`).

---

## 0. Enable GitHub Pages (privacy / terms for store listings)

1. Open [itracksy/itracksy Settings → Pages](https://github.com/itracksy/itracksy/settings/pages).
2. Source: **Deploy from a branch**.
3. Branch: `main`, folder: **/docs**.
4. Confirm the privacy and terms URLs above load.
5. Optional: clear the repo homepage if it still points at `itracksy.com`.

Use the privacy URL in App Store Connect and Partner Center.

---

## 1. macOS direct download — Developer ID + notarization

Users can still download from GitHub Releases. This path is unchanged by the MAS work.

### Certificates & Apple account

1. Apple Developer Program membership.
2. In Xcode → Settings → Accounts → Manage Certificates, create **Developer ID Application**.
3. Export the cert as `.p12` for CI (never commit it).
4. App-specific password (or ASC API key) for **notarytool**.

### Local / Forge behavior

`forge.config.ts` on `darwin` when **not** building MAS:

- Signs with `APPLE_SIGNING_IDENTITY` (default prefix `Developer ID Application`)
- Hardened runtime + `entitlements.plist` (Apple Events / scripting targets for browsers)
- Notarizes with notarytool when `APPLE_ID`, `APPLE_ID_PASSWORD`, `APPLE_TEAM_ID` are set

### CI secrets (`.github/workflows/release-macos.yml`)

| Secret name | Purpose |
| --- | --- |
| `BUILD_CERTIFICATE_BASE64` | Base64-encoded Developer ID Application `.p12` |
| `P12_PASSWORD` | Password for that `.p12` |
| `KEYCHAIN_PASSWORD` | Temporary CI keychain password |
| `APPLE_SIGNING_IDENTITY` | Full identity string, e.g. `Developer ID Application: … (TEAMID)` |
| `APPLE_ID` / `APPLE_ID_PASSWORD` / `APPLE_TEAM_ID` | notarytool |
| `VITE_*` | Analytics/logging build env |

Never commit certificates, profiles, or passwords.

---

## 2. Mac App Store — sandbox + tracking honesty

MAS **requires App Sandbox**. iTracksy still attempts automatic tracking under that constraint and documents limits honestly. Hoang’s decision (2026-12-16): submit with temporary-exception entitlements for browser URLs even though Apple may reject.

### What works under sandbox (expected)

| Feature | Mechanism | Likely in MAS? |
| --- | --- | --- |
| Frontmost application name | `NSWorkspace` / Launch Services | **Yes** (sandbox-friendly) |
| Window titles | `CGWindowListCopyWindowInfo` + **Screen Recording** TCC prompt | **Often**, after user grants Screen Recording in System Settings |
| Browser active-tab URL | Apple Events to Safari / Chrome / Firefox / Edge via `temporary-exception.apple-events` | **Maybe** — entitlement + runtime prompt; Apple may reject the exception or OS may still block |
| Accessibility-based window APIs (`get-windows` path) | Accessibility TCC | **Uncertain** under sandbox; may fail even after prompt |
| Self-update / Developer ID–only entitlements | N/A | **Off** in MAS builds |

Local-only time data (SQLite on device) does not require special network-upload entitlements beyond normal client networking for optional account features.

### Accounts, certificates, App ID, profile (manual)

1. **Apple Developer Program** membership for the team that owns the Mac app.
2. Certificates, Identifiers & Profiles:
   - **Apple Distribution** (historically “Mac App Distribution” / “3rd Party Mac Developer Application”) — signs the `.app`.
   - **Mac Installer Distribution** — signs the `.pkg` from `maker-pkg`.
   - App ID / bundle ID **`com.itracksy.app`** (Mac). If that ID is already taken by another product shape, use **`com.itracksy.app.mas`** and set `MAS_BUNDLE_ID` / Forge `appBundleId` accordingly.
   - **Mac App Store** provisioning profile for that App ID → download to `store/embedded.provisionprofile` (gitignored) or set `MAS_PROVISIONING_PROFILE`.
3. **App Store Connect**: create a **macOS** app record (name **iTracksy**, fallback **iTracksy - Time Tracker**), category Productivity, privacy policy URL = GitHub Pages privacy URL.
4. Listing: Free; age rating; App Privacy = data not collected / stays on device as accurate for this product; screenshots; review notes explaining each temporary exception (browser URL time tracking).

### Build

```bash
# Signed submission build (certs + profile required)
export APPLE_SIGNING_IDENTITY="Apple Distribution: …"
export APPLE_INSTALLER_IDENTITY="3rd Party Mac Developer Installer: …"  # or Mac Installer Distribution
export MAS_PROVISIONING_PROFILE="/path/to/embedded.provisionprofile"
export APPLE_TEAM_ID="XXXXXXXXXX"
# optional if App ID conflict:
# export MAS_BUNDLE_ID="com.itracksy.app.mas"
npm run make:mas

# Unsigned packaging smoke test — ZIP of the MAS .app (not for Transporter)
MAS_SKIP_SIGN=1 npm run make:mas
```

Upload the signed `.pkg` with **Transporter** (or `xcrun altool` / ASC API as appropriate). MAS packages are **not** notarized with Developer ID notarytool.

### Environment / secrets (names only)

| Name | Purpose |
| --- | --- |
| `APPLE_SIGNING_IDENTITY` | Apple Distribution identity string (MAS) |
| `APPLE_INSTALLER_IDENTITY` | Mac Installer Distribution identity |
| `MAS_PROVISIONING_PROFILE` | Path to provisioning profile |
| `MAS_BUNDLE_ID` | Optional override if `com.itracksy.app` conflicts |
| `APPLE_TEAM_ID` | Team ID |
| `MAS_DISTRIBUTION_CERTIFICATE_BASE64` / `MAS_INSTALLER_CERTIFICATE_BASE64` / `P12_PASSWORD` / `KEYCHAIN_PASSWORD` | CI import of MAS `.p12` material (prefer separate secrets from Developer ID) |

Never commit `.p12`, profiles, or passwords.

### Review notes (template)

Explain that iTracksy is a personal time tracker; data stays on device; Screen Recording is used only to read window titles (not to record/upload frames); `temporary-exception.apple-events` targets Safari/Chrome/Firefox/Edge solely to read the active tab URL for time attribution.

---

## 3. Microsoft Store — Partner Center

1. Enroll in [Microsoft Partner Center](https://partner.microsoft.com/dashboard).
2. Reserve the app name (e.g. iTracksy).
3. Open **Product identity** and copy Identity **Name**, **Publisher** (`CN=…`), **Publisher display name**.
4. Put values in CI secrets or a local env file based on `store/msix.identity.example.env`.
5. Store listing: privacy policy URL = GitHub Pages privacy URL.

### Build

```bash
export WINDOWS_STORE_IDENTITY_NAME="…"
export WINDOWS_STORE_PUBLISHER="CN=…"
export WINDOWS_STORE_PUBLISHER_DISPLAY_NAME="…"
npm run make:msix
```

Or **Actions → Store builds → Run workflow**.

### Secrets (names only)

| Secret name | Purpose |
| --- | --- |
| `WINDOWS_STORE_IDENTITY_NAME` | Package identity Name |
| `WINDOWS_STORE_PUBLISHER` | Publisher `CN=…` |
| `WINDOWS_STORE_PUBLISHER_DISPLAY_NAME` | Publisher display name |
| `WINDOWS_STORE_APPLICATION_ID` | Optional application id |
| `WINDOWS_STORE_PACKAGE_DISPLAY_NAME` | Optional display name |

---

## 4. CI

Workflow: `.github/workflows/store-builds.yml` (`workflow_dispatch`).

- **mas** job: `macos-latest`, `npm run make:mas` (expects MAS secrets when not skipping sign).
- **msix** job: Windows runner, `npm run make:msix` with identity env from secrets.

Artifacts are uploaded for download; they are not published to stores automatically.

---

## 5. Related files

- `forge.config.ts`, `forge.store.ts` — Developer ID Mac, MAS, MSIX
- `entitlements.plist` — direct Mac hardened runtime / Apple Events
- `entitlements.mas.plist`, `entitlements.mas.inherit.plist` — App Sandbox + temporary exceptions
- `src/config/distribution.ts` — `direct` | `mas` | `msix`; self-update off for store channels
- `docs/privacy.html`, `docs/terms.html` — GitHub Pages
- `.github/workflows/release-macos.yml` — signed + notarized Mac Releases
- `.github/workflows/store-builds.yml` — MAS + MSIX manual dispatch
- `store/msix.identity.example.env` — MSIX identity placeholders
