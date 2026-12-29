import * as path from "path";

import {
  app,
  BrowserWindow,
  Tray,
  nativeImage,
  Notification,
  session,
  ipcMain,
  dialog,
  globalShortcut,
} from "electron";
import { createIPCHandler } from "electron-trpc/main";
import registerListeners from "./helpers/ipc/listeners-register";
import { router } from "./api";
import { initializeDatabase } from "./api/db/init";
import { createContext } from "./api/trpc";
import { setMainWindowReference, setTrayReference } from "./main/window-references";

import { logger } from "./helpers/logger";
import { startTracking } from "./api/services/trackingIntervalActivity";
import {
  checkAccessibilityPermission,
  checkScreenRecordingPermission,
  requestAccessibilityPermission,
  requestScreenRecordingPermission,
} from "./api/services/userSettings";
import { initializeAutoStart } from "./api/services/autoStart";
import { initializeScheduledSessionMonitoring } from "./api/services/scheduledSessions";
import { initializeSystemMonitor } from "./api/services/systemMonitor";
import { refreshSessionShellControls } from "./main/session-shell-controls";
import { createStartupPermissionChecker } from "./main/startup-permissions";
import { initSentryMain } from "./helpers/sentry/init-main";
import { initializeAutoUpdate } from "./main/auto-update";
import { readPrivacySettings } from "./main/privacy-settings";
import { maybeShowWeeklySummary } from "./api/services/weeklySummary";
import { isOnboardingCompleted, migrateLegacyOnboardingState } from "./api/services/onboarding";

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
// IMPORTANT: This MUST be at the very top before any other code runs,
// otherwise Squirrel update events won't be handled correctly.
if (require("electron-squirrel-startup")) {
  app.quit();
}

// Crash monitoring (no-op in unpackaged/dev unless SENTRY_ENABLE_DEV=1).
initSentryMain();

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuiting: boolean = false;

/**
 * Get the tray instance
 * @returns The tray instance or null if not created yet
 */
export function getTray(): Tray | null {
  return tray;
}

/**
 * Show and focus the main window, optionally navigating to a specific route
 */
// Helper to get mainWindow reference (bypasses TypeScript control flow narrowing)
function getMainWindow(): BrowserWindow | null {
  return mainWindow;
}

export function showMainWindow(route?: string): void {
  if (!mainWindow) {
    createWindow();
    // If route is provided and we just created the window, navigate after load
    const window = getMainWindow();
    if (route && window) {
      window.webContents.once("did-finish-load", () => {
        window.webContents.send("navigate-to", route);
      });
    }
    return;
  }

  // Show the window if it's hidden
  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }

  // Restore the window if it's minimized
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }

  // Bring the window to front and focus it
  mainWindow.focus();

  // Platform-specific window activation
  if (process.platform === "darwin") {
    // On macOS, use setAlwaysOnTop briefly to ensure it comes to front
    mainWindow.setAlwaysOnTop(true);
    mainWindow.setAlwaysOnTop(false);
  } else if (process.platform === "win32") {
    // On Windows, use more aggressive focusing
    mainWindow.setAlwaysOnTop(true);
    mainWindow.setAlwaysOnTop(false);
    mainWindow.moveTop();
  }

  // Navigate to the specified route if provided
  if (route) {
    mainWindow.webContents.send("navigate-to", route);
  }
}

async function createTray() {
  // Request notification permission on macOS
  if (process.platform === "darwin") {
    await app.whenReady();
    if (!Notification.isSupported()) {
      logger.debug("Notifications not supported");
    }
  }

  // Get the correct path to the resources directory
  let iconPath: string;
  const isDev = process.env.NODE_ENV === "development" || !app.isPackaged;

  if (isDev) {
    // In development mode, use the root project directory
    // __dirname in bundled code points to out/main, so go up to project root
    const rootDir = app.getAppPath();
    iconPath =
      process.platform === "win32"
        ? path.join(rootDir, "resources", "icon.ico")
        : path.join(rootDir, "resources", "icon_16x16.png");
  } else {
    // In production mode
    if (process.platform === "darwin") {
      // For macOS, use the Contents/Resources/resources directory
      // (extraResource copies the resources folder into the app bundle)
      iconPath = path.join(process.resourcesPath, "resources", "icon_16x16.png");
      logger.debug("Main: Using macOS production path:", iconPath);
    } else {
      // For Windows and other platforms
      iconPath = path.join(__dirname, "../resources/icon.ico");
    }
  }

  logger.debug("Main: Icon path", iconPath);

  // Check if file exists
  const fs = require("fs");
  if (fs.existsSync(iconPath)) {
    logger.debug("Main: Icon file exists at path", iconPath);
  } else {
    logger.error("Main: Icon file does not exist at path", iconPath);
    logger.debug("Main: __dirname value:", __dirname);
    logger.debug("Main: Resolved absolute path:", path.resolve(iconPath));
    logger.debug("Main: process.cwd():", process.cwd());
    logger.debug("Main: app.getAppPath():", app.getAppPath());

    // Try alternative paths
    const altPaths: string[] = [];

    if (isDev) {
      // Development mode fallbacks
      altPaths.push(
        path.join(
          process.cwd(),
          "resources",
          process.platform === "win32" ? "icon.ico" : "icon_16x16.png"
        ),
        path.join(
          app.getAppPath(),
          "resources",
          process.platform === "win32" ? "icon.ico" : "icon_16x16.png"
        ),
        path.join(
          __dirname,
          "../../resources",
          process.platform === "win32" ? "icon.ico" : "icon_16x16.png"
        ),
        path.join(
          __dirname,
          "../../../resources",
          process.platform === "win32" ? "icon.ico" : "icon_16x16.png"
        )
      );
    } else {
      // Production mode fallbacks
      if (process.platform === "darwin") {
        altPaths.push(
          path.join(process.resourcesPath, "resources", "icon_16x16.png"),
          path.join(app.getAppPath(), "resources", "icon_16x16.png"),
          path.join(__dirname, "../../resources/icon_16x16.png")
        );
      } else {
        altPaths.push(
          path.join(__dirname, "../resources/icon.ico"),
          path.join(process.resourcesPath, "resources", "icon.ico"),
          path.join(app.getAppPath(), "resources", "icon.ico")
        );
      }
    }

    for (const altPath of altPaths) {
      logger.debug("Main: Trying alternative path:", altPath);
      if (fs.existsSync(altPath)) {
        iconPath = altPath;
        logger.debug("Main: Found icon at alternative path:", iconPath);
        break;
      }
    }

    // List directory contents to debug
    try {
      const resourcesDir = path.dirname(iconPath);
      logger.debug("Main: Checking resources directory:", resourcesDir);
      const files = fs.readdirSync(resourcesDir);
      logger.debug("Main: Resources directory contents:", files);
    } catch (err) {
      logger.error("Main: Error reading resources directory:", err);
    }
  }

  const icon = nativeImage.createFromPath(iconPath);
  logger.debug("Main: Created nativeImage, isEmpty:", icon.isEmpty());

  tray = new Tray(icon);
  setTrayReference(tray);
  tray.setToolTip("iTracksy");
  tray.setTitle("");
  await refreshSessionShellControls();

  tray.on("click", () => {
    showMainWindow();
  });
}

function createWindow(): void {
  const preload = path.join(__dirname, "preload.js");
  console.log("Main: Preload path:", preload);
  const iconPath = path.join(__dirname, "../resources/icon.ico");
  const isDev = !app.isPackaged;
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 1000,
    icon: iconPath,
    movable: true,
    webPreferences: {
      devTools: isDev,
      contextIsolation: true,
      nodeIntegration: true,
      nodeIntegrationInSubFrames: false,
      preload: preload,
    },
    // Apply different title bar styles based on the OS
    // macOS: hidden title bar with traffic lights, Windows/Linux: native frame
    ...(process.platform === "darwin"
      ? { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 10, y: 10 } }
      : { frame: true }),
  });

  createIPCHandler({
    router,
    windows: [mainWindow],
    createContext,
  });

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
    // Open DevTools automatically in development
    mainWindow.webContents.openDevTools();
  } else {
    const mainPath = path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`);
    logger.info("Main: Loading main window from:", mainPath);
    logger.info("Main: MAIN_WINDOW_VITE_NAME:", MAIN_WINDOW_VITE_NAME);
    mainWindow.loadFile(mainPath);
  }

  // Set up window references for tRPC window router
  setMainWindowReference(mainWindow);
  void refreshSessionShellControls();

  // Register other IPC listeners (excluding window listeners)
  registerListeners(mainWindow, tray);

  mainWindow.on("close", (event) => {
    if (!isQuiting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });
}

/**
 * Check and request necessary macOS permissions for browser URL tracking
 */
const checkAndRequestPermissions = createStartupPermissionChecker({
  ci: process.env.CI,
  platform: process.platform,
  logger,
  checkAccessibilityPermission,
  checkScreenRecordingPermission,
  showMessageBox: (options) => dialog.showMessageBox(options),
  requestAccessibilityPermission,
  requestScreenRecordingPermission,
});

// Ensure single instance - prevent multiple app instances
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  // Another instance is already running, quit this one
  app.quit();
} else {
  // This is the first instance, handle second instance events
  app.on("second-instance", (event, commandLine, workingDirectory) => {
    // Someone tried to run a second instance, focus our window instead
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      if (!mainWindow.isVisible()) {
        mainWindow.show();
      }
      mainWindow.focus();

      // On Windows, bring to front more aggressively
      if (process.platform === "win32") {
        mainWindow.setAlwaysOnTop(true);
        mainWindow.setAlwaysOnTop(false);
      }
    } else {
      // If no window exists, create one
      createWindow();
    }
  });
}

// Initialize app when ready
app.whenReady().then(async () => {
  try {
    logger.clearLogFile();
    await initializeDatabase();

    // Squirrel (Windows) / ZIP (macOS) auto-update via update.electronjs.org
    initializeAutoUpdate();

    // Initialize auto-start functionality
    initializeAutoStart();

    // Initialize scheduled session monitoring
    initializeScheduledSessionMonitoring();

    // Initialize system monitoring for idle/sleep/lock detection
    initializeSystemMonitor();

    // Check and request permissions before starting tracking
    await checkAndRequestPermissions();

    // Existing installs skip the new wizard; fresh installs wait for Start tracking
    await migrateLegacyOnboardingState();
    const onboardingDone = await isOnboardingCompleted();
    if (onboardingDone) {
      startTracking();
    } else {
      logger.info("[Startup] Waiting for onboarding before starting tracking");
    }

    // Weekly focus summary (once per week; respects settings opt-out)
    setTimeout(() => {
      maybeShowWeeklySummary().catch((error) => {
        logger.error("[WeeklySummary] Startup check failed", { error });
      });
    }, 15_000);
  } catch (error) {
    logger.error("[app.whenReady] Failed to initialize database:", error);
  }

  await createTray();
  createWindow();

  // Register a global shortcut to debug ghost windows
  globalShortcut.register("CommandOrControl+Shift+Alt+D", () => {
    import("./main/debug-windows").then(({ debugGhostWindows }) => {
      debugGhostWindows();
    });
  });

  // Modify CSP to allow scripts from PostHog and inline scripts
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [
          "default-src 'self'; " +
            "script-src 'self' 'unsafe-inline' https://*.posthog.com; " +
            "connect-src 'self' https://*.posthog.com https://*.ingest.de.sentry.io https://*.sentry.io; " +
            "img-src 'self' data: https://*.posthog.com; " +
            "style-src 'self' 'unsafe-inline'; " +
            "frame-src 'self';",
        ],
      },
    });
  });

  // Second lock on usage data: whatever the window tries, including retries of earlier
  // events, nothing reaches PostHog while the answer is not yes.
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ["https://*.posthog.com/*"] },
    (_details, callback) => {
      callback({ cancel: readPrivacySettings().usageAnalytics !== true });
    }
  );
});

// Handle app quit
app.on("before-quit", () => {
  isQuiting = true;
  globalShortcut.unregisterAll();
});

//osX only
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  } else {
    showMainWindow();
  }
});

export {};

//osX only ends
// This allows TypeScript to pick up the magic constants that's auto-generated by Forge's Vite
// plugin that tells the Electron app where to look for the Vite-bundled app code (depending on
// whether you're running in development or production).
export declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string;
export declare const MAIN_WINDOW_VITE_NAME: string;
// Preload types
interface ThemeModeContext {
  toggle: () => Promise<boolean>;
  dark: () => Promise<void>;
  light: () => Promise<void>;
  system: () => Promise<boolean>;
  current: () => Promise<"dark" | "light" | "system">;
}

declare global {
  interface Window {
    themeMode: ThemeModeContext;
    electronNotification?: {
      send: (data: any) => Promise<void>;
      close: () => Promise<void>;
      action: () => Promise<void>;
      extendSession: (minutesToAdd: number) => Promise<any>;
      onNotification: (callback: (data: any) => void) => void;
      notifyReady: () => void;
    };
  }
}
