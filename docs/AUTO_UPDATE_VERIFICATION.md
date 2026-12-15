# Auto-update verification (issue #28)

Status as of the growth fixes PR that wires `update-electron-app` back into the main process and fixes GitHub Releases semver compare.

## What was broken

1. **Docs vs code**: `docs/AUTO_UPDATE_*.md` described `update-electron-app`, but the main process never called it. Production relied only on the in-app `VersionChecker` toast + manual download.
2. **Semver compare**: `checkForUpdates` used string compare (`"1.0.294" > "1.0.9"` is **false** in lexicographic order). Old builds on 1.0.9-style versions would not be prompted.
3. **Missing `app_version`**: ~28 PostHog users send no version (pre–super-props builds). That does **not** block update.electronjs.org or GitHub Releases checks — those use the binary’s Electron/`app.getVersion()`, not PostHog.

## Platform matrix

| Channel | Mechanism | Prompt path | Notes |
| --- | --- | --- | --- |
| Windows direct (Squirrel) | `update-electron-app` → update.electronjs.org → GitHub Releases `RELEASES` | Native dialog after download (`onNotifyUser`) | Store/MSIX skips self-update (`shouldUseSelfUpdate() === false`) |
| macOS direct (ZIP) | Same public update service; needs signed+notarized ZIP | Native dialog after download | 1.0.294 Mac asset blocked until `APPLE_ID_PASSWORD` is fixed — leave alone |
| Linux (deb/ZIP) | **Not** supported by update.electronjs.org | `VersionChecker` → GitHub `/releases/latest` → download toast | Semver fix applies here |
| Microsoft Store | Store updater | N/A in-app | Intentionally skipped |

## Code paths verified (static / unit)

- [x] `initializeAutoUpdate()` called from `src/main.ts` after DB init
- [x] Skips unpackaged, store distribution, and non-darwin/win32
- [x] `isNewerVersion("1.0.294", "1.0.9") === true` (unit test)
- [x] `VersionChecker` still auto-checks hourly and toasts with download actions (Linux + fallback everywhere)
- [x] `update_available` analytics from native updater notify and from VersionChecker toast
- [ ] End-to-end: install an older Squirrel build, publish a newer release, confirm dialog (needs Windows packaged build + live Releases)
- [ ] End-to-end: Linux deb/ZIP sees toast for newer tag
- [ ] End-to-end: macOS after notarized asset exists
- [ ] PostHog insight “Weekly active users by app version” shifts toward 1.0.294+ after rollout

## Old builds without PostHog `app_version`

They still get:

1. **Windows/Mac direct**: update.electronjs.org compares the installed app version to the latest GitHub Release (independent of analytics).
2. **All platforms**: VersionChecker uses `app.getVersion()` vs GitHub `tag_name` with numeric semver.

No migration of PostHog properties is required for the update prompt itself. After they update, `registerAnalyticsSuperProperties` attaches `app_version` on new events.
