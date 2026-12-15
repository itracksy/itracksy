# Mac App Store sandbox research: automatic tracking for iTracksy

**Date:** 2026-12-16  
**Status:** Research only — no portal certs, App Store Connect records, uploads, or submissions until Hoang decides.  
**Companion notes / local probe logs:** `~/source/.agent-reports/itracksy-mas-2026-12-16/`

This document answers: what automatic tracking can survive a **sandboxed** Mac App Store (MAS) build of iTracksy (Electron), how peers handle it, App Review risk, and ranked options.

---

## Executive recommendation

**Ship a MAS build that tracks what the sandbox clearly allows, and keep full tracking on the existing Developer ID / GitHub Releases channel.**

| Layer | In MAS? | Mechanism |
| --- | --- | --- |
| Frontmost **app** (name / bundle id) | Yes | `NSWorkspace` (+ activate notifications) |
| **Window titles** | Likely yes after user grant | `CGWindowListCopyWindowInfo` + Screen Recording TCC (`CGRequestScreenCaptureAccess`) |
| **Browser URLs** | Technically yes; review risk | `temporary-exception.apple-events` (or `scripting-targets` where available) + Automation TCC |
| **AXUIElement** deep UI | No for new MAS apps | Blocked by App Sandbox; no public entitlement |
| **Lock / sleep** | Yes | Electron `powerMonitor` (already used) / distributed notifications / session dict |
| **Idle** (mouse/keyboard) | Usually yes | `CGEventSource.secondsSinceLastEventType` (iTracksy currently does **not** pause on idle) |
| **Launch at login** | Yes with consent | Electron `app.setLoginItemSettings` → `SMAppService` (MAS helper pattern) |

**Do not** submit a “full Timing-class” tracker that depends on Accessibility control of other apps. Peers who need that (Timing, Qbserve) stay **off** the Mac App Store. Peers who stay on MAS either drop auto-track (Clockify MAS) or are manual timers (Session, Be Focused).

**Recommended product shape:** MAS = automatic **app + window title** tracking (+ optional browser URLs only if Hoang accepts rejection/appeal risk); Direct = current full stack via `get-windows` / Accessibility where needed. Document the gap in the listing.

**Effort (engineering, not calendar):** Medium for MAS packaging + Screen Recording UX + distribution flags already sketched on `cursor/mas-full-tracking-cdcf`; Low–Medium extra for a hardened URL path (entitlement justification + fallbacks); High if pursuing Accessibility exceptions or a Safari/Chrome extension URL pipeline.

---

## 1. What works in the sandbox today

### 1.1 Frontmost app — `NSWorkspace`

**Works under App Sandbox.** `NSWorkspace.shared.frontmostApplication` and `NSWorkspace.didActivateApplicationNotification` are the standard, sandbox-friendly way to know which app is active.

**Local probe (ad-hoc sandboxed `com.itracksy.sandboxprobe`):** returned frontmost app (during test: `loginwindow` because the session was locked). Container env confirmed: `APP_SANDBOX_CONTAINER_ID=com.itracksy.sandboxprobe`, home redirected under `~/Library/Containers/…`.

### 1.2 Window titles — `CGWindowListCopyWindowInfo` + Screen Recording TCC

**Sandbox-legal.** Listing windows via CoreGraphics is allowed inside the sandbox ([Blake Crosley / 941 Tiles write-up](https://blakecrosley.com/blog/window-manager-mac-app-store-sandbox): CGWindowList is sandbox-legal; Accessibility *control* is not).

**Titles are gated by TCC, not by an App Store entitlement:**

- Without Screen Recording permission, `CGWindowListCopyWindowInfo` still returns geometry / owner metadata, but **`kCGWindowName` is withheld** and sharing state is degraded ([Stack Overflow](https://stackoverflow.com/questions/62167614/cgwindowlistcopywindowinfo-returns-info-with-kcgwindowsharingstate-set-to-0); [Figment / XCUITest notes](https://figment.so/blog/mac-screen-recording-xcuitest)).
- Request with `CGPreflightScreenCaptureAccess` / `CGRequestScreenCaptureAccess` (macOS 10.15+). Add `NSScreenCaptureUsageDescription` in Info.plist.
- **macOS 14/15:** prompts still work for sandboxed apps; Sequoia also adds periodic re-prompts / reminder sheets for screen capture ([alt-tab-macos #3497](https://github.com/lwouis/alt-tab-macos/pull/3497)). Permission is per code-signing identity.

**Local probe:** with `CGPreflightScreenCaptureAccess=true`, sandboxed process returned **real titles** for other apps (e.g. Chrome tab titles). This matches “titles available after Screen Recording grant,” not “sandbox forbids titles.”

### 1.3 Accessibility API — `AXUIElement`

**Effectively unavailable for new sandboxed / MAS apps that inspect or control other apps.**

Apple’s App Sandbox Design Guide: you can make your own app accessible, but you **cannot sandbox an assistive app that controls another app**. Apple DTS has told developers Accessibility APIs from a sandboxed app are not possible — distribute outside the store ([Blake Crosley](https://blakecrosley.com/blog/window-manager-mac-app-store-sandbox)). Older MAS apps that still use AX are often **grandfathered pre-sandbox** ([pointum on SO](https://stackoverflow.com/questions/32116095/how-to-use-accessibility-with-sandboxed-app)).

**Local probe:** sandboxed `AXUIElementCopyAttributeValue` on the frontmost app → `kAXErrorCannotComplete` (`-25204`). Unsandboxed without Accessibility trust → `kAXErrorAPIDisabled` (`-25211`).

**Implication for iTracksy:** any path that requires AX for document paths / deep UI (Timing-style) will **not** be a reliable MAS strategy.

### 1.4 Browser URLs — Apple Events / ScriptingBridge

Under sandbox, sending Apple Events to other apps requires:

1. Entitlement: prefer `com.apple.security.scripting-targets` when the target publishes access groups; otherwise `com.apple.security.temporary-exception.apple-events` with explicit bundle IDs ([Apple archive docs](https://developer.apple.com/library/archive/documentation/Miscellaneous/Reference/EntitlementKeyReference/Chapters/AppSandboxTemporaryExceptionEntitlements.html)).
2. Runtime: Automation TCC / `NSAppleEventsUsageDescription`.
3. **App Store Connect “App Sandbox Information”** — explain every temporary exception ([ASC reference](https://developer.apple.com/help/app-store-connect/reference/app-uploads/app-sandbox-information/)).

**Review risk is real but not automatic rejection:**

- Safari temporary exception has been **approved** when justified ([SO: approved after ~1 month](https://stackoverflow.com/questions/12858642/mac-app-rejection-temporary-exception-entitlement-key-for-safari)).
- Deprecated / wrong use of apple-events (e.g. Mail when scripting-targets exists) → rejection ([SO](https://stackoverflow.com/questions/22148986/mac-app-store-rejects-use-of-deprecated-sandbox-entitlement)).
- Finder / System Events exceptions → **likely rejection** ([QA1888](https://developer.apple.com/library/archive/qa/qa1888/_index.html)).
- Cascable Studio (2024): weeks of rejections/appeals over apple-events + other entitlements; incomplete Sandbox Information made it worse ([Kennett](https://ikennd.ac/blog/2024/12/journey-to-cascable-studio-pt-1-app-review/), [Tsai](https://mjtsai.com/blog/2024/12/19/cascable-studio-rejected-from-the-app-store/)).

**Local probe:** sandboxed probe with `temporary-exception.apple-events` for `com.google.Chrome` successfully returned the active tab URL via AppleScript. System Events scripting failed under sandbox (expected; do not request System Events for MAS).

`get-windows` documents that sandboxed Electron apps need proper entitlements + usage strings for the `.url` property ([npm get-windows](https://www.npmjs.com/package/get-windows)).

### 1.5 Browser extensions + native messaging (URL source)

**Technically viable** as a MAS-friendly *optional* URL channel:

- Extension observes active tab; talks to the desktop app via native messaging / local localhost / app group patterns appropriate to MAS.
- Avoids Apple Events temporary exceptions.
- Cost: per-browser extensions, Chrome Web Store / Firefox AMO / Safari Web Extension review, user install friction, and MAS rules against downloading standalone code that changes the app ([Guideline 2.4.5(iv)](https://developer.apple.com/app-store/review/guidelines/)).

Qbserve already uses extensions for some browsers outside the store ([Qbserve support](https://qotoqot.com/qbserve/support/)). ActivityWatch similarly uses extensions for tab URLs.

**Fit for iTracksy:** good long-term if Apple rejects apple-events; not needed for v1 if app+title is enough.

### 1.6 Launch at login — `SMAppService` / Electron login items

**Allowed with user consent.** Guideline [2.4.5(iii)](https://developer.apple.com/app-store/review/guidelines/): no auto-launch **without consent**; spawn-after-quit without consent is also disallowed.

- macOS 13+: `SMAppService` login items / `SMAppService.mainApp` ([Apple docs](https://developer.apple.com/documentation/servicemanagement/smappservice)).
- Electron MAS historically ships a Login Helper under `Contents/Library/LoginItems/` ([electron#10856](https://github.com/electron/electron/pull/10856)); Electron 23+ unified `setLoginItemSettings` on SMAppService for MAS and non-MAS ([electron#37244](https://github.com/electron/electron/pull/37244)).
- iTracksy already uses `app.get/setLoginItemSettings` in `src/api/services/autoStart.ts` — verify MAS helper packaging when/if a MAS target lands.

### 1.7 Idle / lock / sleep

| Signal | MAS / sandbox | iTracksy today |
| --- | --- | --- |
| Lock / unlock | Electron `powerMonitor` `lock-screen` / `unlock-screen`; also `com.apple.screenIsLocked` / `Unlocked` distributed notifications; `CGSessionCopyCurrentDictionary()["CGSSessionScreenIsLocked"]` | Used (`systemMonitor.ts`) |
| Sleep / resume | `powerMonitor` suspend/resume | Used |
| Idle (HID) | `CGEventSource.secondsSinceLastEventType` — worked in local sandboxed probe | **Intentionally not used** for pausing |

Clockify’s **MAS** build drops idle detection and Auto Tracker ([Clockify Mac help](https://clockify.me/help/apps/mac-desktop-app)); their direct download keeps both.

---

## 2. Real precedents (MAS vs direct)

| Product | On MAS? | Automatic tracking on MAS? | Notes / sources |
| --- | --- | --- | --- |
| **Timing** | No (explicit) | N/A | “Sandboxing rules would restrict the details Timing can track” — [pricing FAQ](https://timingapp.com/pricing?lang=); needs Accessibility / Device Control for titles/docs/URLs ([permissions help](https://timingapp.com/help/accessibility-permission)). |
| **Qbserve** | No (explicit) | N/A | “Sandboxed apps cannot automatically track time” — [support](https://qotoqot.com/qbserve/support/). Uses Accessibility + optional browser extensions. |
| **Clockify** | Yes (reduced) | **No** Auto Tracker / idle on MAS | MAS policy; full features only from website download — [help](https://clockify.me/help/apps/mac-desktop-app). |
| **RescueTime** | Primarily direct | Needs Accessibility + Automation for titles/URLs | [permissions article](https://help.rescuetime.com/article/59-how-do-i-enable-accessibility-permissions-on-mac-osx). |
| **Rize / Rize** | Direct-oriented | Accessibility + Screen & System Audio for titles/URLs | Compared in [Mac tracker guide](https://knowledgework.ai/guides/time-tracking-app-for-mac). |
| **Toggl Track** | Has Mac apps | Timeline / titles limited; not MAS-first auto-tracker | Same guide. |
| **Session** | Yes | Manual Pomodoro / focus sessions | [App Store](https://apps.apple.com/in/app/session-pomodoro-focus-timer/id1521432881) — not background app/window attribution. |
| **Be Focused** | Yes | Manual timer | [App Store](https://apps.apple.com/us/app/be-focused-pomodoro-timer/id973134470?mt=12). |
| **Calliday / Horario** | Direct (marketing) | Full auto | Positioned outside MAS constraints ([Calliday](https://www.calliday.app/), [Horario](https://www.horario.io/)). |

**Pattern:** full automatic trackers leave the MAS; MAS productivity apps that remain are timers/manual, or ship a **stripped** MAS SKU (Clockify).

---

## 3. App Review guidelines & entitlement justification

Relevant **[2.4.5](https://developer.apple.com/app-store/review/guidelines/)** (Mac extras):

- **(i)** Must be sandboxed; use appropriate APIs for other apps’ data.
- **(iii)** No login/startup without consent; no leftover processes after quit without consent.
- **(vii)** Updates only via Mac App Store (disable Electron self-update — already the store-channel rule).

**2.5.x** (software requirements): privacy strings, no misuse of sensitive APIs; Screen Recording must match actual behavior (titles only — say so in review notes and privacy nutrition labels).

**Temporary exceptions:** document each key + every array value in App Sandbox Information; file Feedback Assistant if working around a missing sandbox feature and cite the bug ID ([ASC](https://developer.apple.com/help/app-store-connect/reference/app-uploads/app-sandbox-information/)). Incomplete Sandbox Information correlates with rejection loops ([Cascable](https://ikennd.ac/blog/2024/12/journey-to-cascable-studio-pt-1-app-review/)).

---

## 4. Electron specifics

### 4.1 MAS Electron build

- Only the **MAS** Electron build runs under App Sandbox; standard darwin build fails when sandboxed ([Electron MAS guide](https://www.electronjs.org/docs/latest/tutorial/mac-app-store-submission-guide)).
- Disabled / changed: `crashReporter`, `autoUpdater`; some capture/a11y/DNS behaviors differ.

### 4.2 `get-windows`

- macOS helper uses CoreGraphics (+ optional Accessibility / Screen Recording flags).
- Options `accessibilityPermission` / `screenRecordingPermission` control whether the helper *prompts*; titles empty if screen recording denied; URL needs Automation + entitlements ([npm](https://www.npmjs.com/package/get-windows)).
- Helper binary must be unpackable from asar and share the app’s TCC identity when possible; ad-hoc helper binaries cannot receive TCC grants on their own ([Hermes issue](https://github.com/NousResearch/hermes-agent/issues/88468)).
- Under MAS sandbox, **AX-backed features will fail**; rely on CGWindowList + NSWorkspace (+ Apple Events for URL).

### 4.3 Signing / entitlements

- `com.apple.security.app-sandbox` required; inherit plist for helpers.
- JIT / unsigned executable memory typically needed for Chromium/Electron.
- Hardened Runtime is for Developer ID; MAS uses Apple Distribution + provisioning profile + Installer cert for `.pkg` (`@electron-forge/maker-pkg` / `@electron/osx-sign`).
- Optional Swift helper: only if Node addon packaging/TCC identity is painful; not required for NSWorkspace / CGWindowList / Apple Events themselves.

### 4.4 iTracksy code touchpoints

- Tracking loop: `src/api/services/trackingIntervalActivity.ts` → `get-windows`.
- Lock/sleep: `src/api/services/systemMonitor.ts` → Electron `powerMonitor`.
- Login item: `src/api/services/autoStart.ts`.
- Channel flags: `src/config/distribution.ts` (`direct` | `mas` | `msix` once restored).

---

## 5. Local probe summary (cheap test)

Built an ad-hoc signed sandboxed app at  
`~/source/.agent-reports/itracksy-mas-2026-12-16/sandbox-probe/`  
(bundle id `com.itracksy.sandboxprobe`).

| API | Sandboxed outcome |
| --- | --- |
| Container / home redirect | Confirmed |
| `NSWorkspace` frontmost | OK |
| `CGWindowListCopyWindowInfo` titles | OK when Screen Recording preflight true |
| `CGPreflightScreenCaptureAccess` | true on this machine |
| `AXUIElement` other-app | Fail (`CannotComplete`) |
| Chrome Apple Events → URL | **OK** with temporary-exception |
| System Events AppleScript | Fail |
| `CGSessionCopyCurrentDictionary` lock | OK |
| `CGEventSource` idle seconds | OK |

Caveats: one machine, Screen Recording already grantable/true for the probe identity; screen was locked during parts of the run. Re-verify on a clean TCC state before trusting production UX.

---

## 6. Options ranked

Ranking = **(tracking fidelity that survives) × (likelihood of App Review approval)** for a *new* Electron time tracker.

### Option A — App + window titles only (Screen Recording)

- **Survives:** frontmost app, window titles, lock/sleep, launch at login, optional idle.
- **Missing:** browser URL / document path depth (unless title already contains them).
- **Approval likelihood:** **High** if privacy copy is honest (no frame upload; titles only) and no aggressive temporary exceptions.
- **Effort:** Medium (MAS packaging, TCC prompts, UX, disable self-update).
- **Verdict:** **Recommended default MAS SKU.**

### Option B — A + browser URLs via `temporary-exception.apple-events`

- **Survives:** A + Safari/Chrome/Firefox/Edge URLs (as in local probe / `get-windows` `.url`).
- **Approval likelihood:** **Medium / uncertain** — historically possible with careful Sandbox Information; Cascable shows painful escalations; Clockify chose to strip auto-track on MAS instead.
- **Effort:** Medium+ (entitlements, per-browser Automation prompts, review notes, appeal readiness).
- **Verdict:** Optional second submission if Hoang accepts delay/rejection risk. Keep Direct channel full either way.

### Option C — A + browser extensions for URLs

- **Survives:** A + URLs without apple-events entitlement.
- **Approval likelihood:** **Medium–High** for the app binary; extension stores are separate.
- **Effort:** High (multi-browser extensions, install UX, messaging bridge).
- **Verdict:** Plan B if B is rejected or Hoang refuses temporary exceptions.

### Option D — Submit “full” Accessibility + temporary exceptions hoping for exception

- **Survives:** Timing-class fidelity **if** Apple granted a custom exception (rare/unlikely for new apps).
- **Approval likelihood:** **Very low** (DTS guidance + Timing/Qbserve staying off MAS).
- **Effort:** High + open-ended review.
- **Verdict:** **Not recommended.**

### Option E — MAS = manual / timer-only (Clockify pattern); auto-track Direct only

- **Survives:** Marketing presence on MAS; auto-track remains Developer ID.
- **Approval likelihood:** **Highest.**
- **Effort:** Low–Medium (feature flags).
- **Verdict:** Safest if “be on the store” matters more than MAS auto-track. Conflicts with Hoang’s earlier “full tracking on MAS” preference — use only if research changes that call.

### Option F — Skip MAS entirely (Timing/Qbserve pattern)

- **Survives:** Full Direct tracking only.
- **Approval likelihood:** N/A.
- **Effort:** None for MAS.
- **Verdict:** Valid if MAS SKU quality would confuse users (“why doesn’t URL tracking work?”).

---

## 7. Recommended approach (decision pack for Hoang)

1. **Keep Developer ID GitHub Releases as the full-fidelity product** (current behavior).
2. **If MAS is still desired:** implement **Option A** first (app + titles + existing lock/sleep + login item). Honest listing copy: “Mac App Store edition tracks apps and window titles after Screen Recording permission; website URLs and advanced window details are available in the direct Mac download.”
3. **Optionally** try **Option B** in a later binary with narrow browser bundle IDs + excellent Sandbox Information — expect possible rejection/appeal; do not block Direct releases on that outcome.
4. **Do not** gate the company on Option D.
5. Re-run TCC-clean probes on macOS 14 and 15 before submission (titles empty without Screen Recording; prompts via `CGRequestScreenCaptureAccess`).

---

## 8. Sources

### Apple / platform

- [App Store Review Guidelines — 2.4.5](https://developer.apple.com/app-store/review/guidelines/)
- [App Sandbox Temporary Exception Entitlements](https://developer.apple.com/library/archive/documentation/Miscellaneous/Reference/EntitlementKeyReference/Chapters/AppSandboxTemporaryExceptionEntitlements.html)
- [ASC — App Sandbox information](https://developer.apple.com/help/app-store-connect/reference/app-uploads/app-sandbox-information/)
- [QA1888 — Sandboxing and Automation](https://developer.apple.com/library/archive/qa/qa1888/_index.html)
- [QA1773 — Common sandboxing issues](https://developer.apple.com/library/archive/qa/qa1773/_index.html)
- [SMAppService](https://developer.apple.com/documentation/servicemanagement/smappservice)
- [CGSessionCopyCurrentDictionary](https://developer.apple.com/documentation/coregraphics/cgsessioncopycurrentdictionary())

### Electron / packages

- [Electron — Mac App Store submission guide](https://www.electronjs.org/docs/latest/tutorial/mac-app-store-submission-guide)
- [electron#10856 — MAS login helper](https://github.com/electron/electron/pull/10856)
- [electron#37244 — SMAppService login items](https://github.com/electron/electron/pull/37244)
- [get-windows (npm)](https://www.npmjs.com/package/get-windows)

### Precedents & reports

- [Timing — not on MAS](https://timingapp.com/pricing?lang=)
- [Qbserve — not on MAS](https://qotoqot.com/qbserve/support/)
- [Clockify Mac — MAS lacks Auto Tracker / idle](https://clockify.me/help/apps/mac-desktop-app)
- [RescueTime permissions](https://help.rescuetime.com/article/59-how-do-i-enable-accessibility-permissions-on-mac-osx)
- [Safari apple-events approved (SO)](https://stackoverflow.com/questions/12858642/mac-app-rejection-temporary-exception-entitlement-key-for-safari)
- [Cascable Studio App Review (2024)](https://ikennd.ac/blog/2024/12/journey-to-cascable-studio-pt-1-app-review/)
- [Blake Crosley — sandbox vs Accessibility / CGWindowList](https://blakecrosley.com/blog/window-manager-mac-app-store-sandbox)
- [CGWindowList + Screen Recording titles](https://stackoverflow.com/questions/62167614/cgwindowlistcopywindowinfo-returns-info-with-kcgwindowsharingstate-set-to-0)
- [Screen Recording TCC behavior](https://figment.so/blog/mac-screen-recording-xcuitest)

### Local artifacts

- `~/source/.agent-reports/itracksy-mas-2026-12-16/research-notes.md`
- `~/source/.agent-reports/itracksy-mas-2026-12-16/sandbox-probe/` (`sandboxed-run2.log`, `sandboxed-ae-ax.log`)
