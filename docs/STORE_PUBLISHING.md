# Publishing iTracksy to the Mac App Store and Microsoft Store

This guide lists **manual steps Hoang must do** (accounts, certificates, store records) and how the repo’s store packaging fits in. The former `itracksy.com` / `itracksy-web` site must **not** be restored; privacy and terms are served from **GitHub Pages** in this repo (`docs/`).

## Stack

| Item | Value |
| --- | --- |
| Runtime | Electron + Electron Forge (Vite plugin) |
| Direct downloads | GitHub Releases (DMG / Squirrel / deb) |
| Mac App Store target | `npm run make:mas` → `@electron-forge/maker-pkg` (`--platform=mas`) |
| Microsoft Store target | `npm run make:msix` → `@electron-forge/maker-appx` |
| Bundle ID | `com.itracksy.app` |
| Privacy / Terms URLs | `https://itracksy.github.io/itracksy/privacy.html` and `…/terms.html` |

Self-update against GitHub is **disabled** when `VITE_ITRACKSY_DISTRIBUTION` / `process.mas` / `process.windowsStore` indicates a store build.

---

## 0. Enable GitHub Pages (required for store privacy URL)

1. Open [itracksy/itracksy Settings → Pages](https://github.com/itracksy/itracksy/settings/pages).
2. Source: **Deploy from a branch**.
3. Branch: `main`, folder: **/docs**.
4. Save. Confirm:
   - Privacy: https://itracksy.github.io/itracksy/privacy.html  
   - Terms: https://itracksy.github.io/itracksy/terms.html  
5. Optional: clear the repo homepage field if it still points at `itracksy.com`.

Use these URLs in App Store Connect and Partner Center privacy fields.

---

## 1. Mac App Store — accounts & certificates (manual)

1. **Apple Developer Program** membership (paid) for the team that will own `com.itracksy.app`.
2. In Xcode → Settings → Accounts → Manage Certificates, create:
   - **Apple Distribution** (app signing for submission; historically “Mac App Distribution” / “3rd Party Mac Developer Application”).
   - **Mac Installer Distribution** (signs the `.pkg` from `maker-pkg`).
3. [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources):
   - Create App ID / bundle ID **`com.itracksy.app`** (Mac).
   - Create a **Mac App Store** provisioning profile for that App ID; download it.
4. Place the profile at `store/embedded.provisionprofile` (gitignored) **or** set:
   - `MAS_PROVISIONING_PROFILE=/absolute/path/to/profile.provisionprofile`
5. **App Store Connect**: create a Mac app record with bundle id `com.itracksy.app`, category Productivity, privacy policy URL = GitHub Pages privacy URL above.
6. Listing assets (screenshots, description, support URL = GitHub repo or Issues). Support / marketing URL must not point at the removed website.

### Build locally / CI

```bash
# Signed submission build (certs + profile required)
export APPLE_SIGNING_IDENTITY="Apple Distribution: …"
export APPLE_INSTALLER_IDENTITY="3rd Party Mac Developer Installer: …"  # or Mac Installer Distribution
export MAS_PROVISIONING_PROFILE="/path/to/embedded.provisionprofile"
export APPLE_TEAM_ID="XXXXXXXXXX"
npm run make:mas

# Unsigned packaging smoke test (no submission) — produces a ZIP of the MAS .app
MAS_SKIP_SIGN=1 npm run make:mas
```

With signing credentials, `make:mas` produces a `.pkg`. Upload that with **Transporter**. `MAS_SKIP_SIGN=1` only verifies packaging and writes a zip under `out/make/zip/mas/`.

### Environment / secrets (names only)

| Name | Purpose |
| --- | --- |
| `APPLE_SIGNING_IDENTITY` | Apple Distribution identity string |
| `APPLE_INSTALLER_IDENTITY` | Mac Installer Distribution identity |
| `MAS_PROVISIONING_PROFILE` | Path to provisioning profile |
| `APPLE_TEAM_ID` | Team ID |
| `BUILD_CERTIFICATE_BASE64` / `P12_PASSWORD` / `KEYCHAIN_PASSWORD` | Existing CI patterns for importing `.p12` (reuse carefully; MAS needs Distribution + Installer, not only Developer ID) |

Never commit `.p12`, profiles, or passwords.

---

## 2. Microsoft Store — accounts & identity (manual)

1. Enroll in [Microsoft Partner Center](https://partner.microsoft.com/dashboard) (developer account).
2. **Reserve** the app name (e.g. iTracksy).
3. Open the product → **Product identity** and copy:
   - Package/Identity **Name**
   - **Publisher** (CN=…)
   - **Publisher display name**
4. Put values in CI secrets or a local env file copied from `store/msix.identity.example.env` (do not commit real values if you treat the Publisher CN as sensitive).
5. Create the store listing; set privacy policy URL to the GitHub Pages privacy URL.
6. Screenshots and store description; age rating / capabilities as Partner Center asks.

### Build (Windows runner)

```bash
export WINDOWS_STORE_IDENTITY_NAME="…"
export WINDOWS_STORE_PUBLISHER="CN=…"
export WINDOWS_STORE_PUBLISHER_DISPLAY_NAME="…"
npm run make:msix
```

Upload the AppX/MSIX package through Partner Center.

### Secrets (names only)

| Name | Purpose |
| --- | --- |
| `WINDOWS_STORE_IDENTITY_NAME` | Package identity Name |
| `WINDOWS_STORE_PUBLISHER` | Publisher CN=… |
| `WINDOWS_STORE_PUBLISHER_DISPLAY_NAME` | Publisher display name |
| `WINDOWS_STORE_APPLICATION_ID` | Optional application id |
| `WINDOWS_STORE_PACKAGE_DISPLAY_NAME` | Optional display name |

---

## 3. CI

Workflow: `.github/workflows/store-builds.yml` (`workflow_dispatch`).

- **mas** job: `macos-latest`, `npm run make:mas` (expects secrets listed above when not skipping sign).
- **msix** job: `windows-latest`, `npm run make:msix` with identity env from secrets.

Artifacts are uploaded for download; they are not published to stores automatically.

---

## 4. Store approval blockers (read carefully)

### Mac App Store / App Sandbox

iTracksy’s core feature is **automatic active-window tracking** via:

- **Accessibility** APIs (`systemPreferences.isTrustedAccessibilityClient`, `get-windows`)
- **Screen Recording** (browser URL / richer window metadata)
- **Apple Events** / scripting toward browsers (Safari, Chrome, Firefox, Edge) — see `entitlements.plist` for direct builds

Under the **App Sandbox** (required for MAS):

| Capability | Direct (Developer ID) | MAS sandbox |
| --- | --- | --- |
| Read other apps’ window titles | Works with user permission | **Likely blocked / rejected** without rare temporary exceptions Apple seldom grants for time trackers |
| Browser URL via Apple Events | Entitled in direct `entitlements.plist` | **High rejection risk** |
| Login Items / open-at-login | `app.setLoginItemSettings` | Restricted; may need SMAppService / different UX |
| `autoUpdater` / self-update | Optional via GitHub | **Disabled** in Electron MAS builds and in our store channel |
| Crash reporter | Available | Disabled in MAS Electron |

**Honest status:** shipping a *fully featured* tracker on the Mac App Store is a **product/policy blocker**, not only a packaging gap. Options:

1. Keep MAS packaging ready, but expect review to reject Accessibility/Screen Recording/Apple Events usage for competing-app monitoring; or  
2. Ship a **degraded MAS edition** (manual timers / boards only, no automatic window tracking) — not implemented as a separate UX yet; channel helpers exist in `src/config/distribution.ts`; or  
3. Continue **direct GitHub + Developer ID** distribution for the full product, and treat MAS as optional/future.

`entitlements.mas.plist` enables sandbox + network client + user-selected files only. It does **not** claim Accessibility or Screen Recording entitlements that would make full tracking sandbox-safe.

### Microsoft Store

- Desktop Electron apps typically use **full trust** / desktop bridge packaging (`maker-appx`). Confirm Partner Center capability declarations.
- Self-update must stay **off** for store packages (already gated).
- Window tracking on Windows generally works better under full-trust MSIX than under macOS sandbox, but still declare privacy text accurately.

---

## 5. Verification checklist (engineering)

- [ ] `npm ci && npm run lint && npm run type-check && npm test`
- [ ] No remaining `itracksy.com` links in app UI / CSP / update flows
- [ ] GitHub Pages privacy/terms URLs resolve after Pages is enabled
- [ ] `MAS_SKIP_SIGN=1 npm run make:mas` produces a pkg/app on macOS (smoke)
- [ ] Store About UI hides “Check for Updates” and points Privacy/Terms/GitHub at Pages/repo

---

## 6. Related files

- `forge.config.ts`, `forge.store.ts` — packaging targets  
- `entitlements.mas.plist`, `entitlements.mas.inherit.plist` — sandbox  
- `src/config/app-urls.ts`, `src/config/distribution.ts` — URLs + store channel  
- `docs/privacy.html`, `docs/terms.html` — GitHub Pages legal pages  
- `store/msix.identity.example.env` — MSIX identity placeholders  
