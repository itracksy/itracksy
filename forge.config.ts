// forge.config.ts - Configuration for Electron Forge build process

import type { ForgeConfig, ForgePackagerOptions } from "@electron-forge/shared-types";
import { readdirSync, rmdirSync, statSync } from "node:fs";
import path, { join, normalize } from "node:path";
import { MakerDeb } from "@electron-forge/maker-deb";
import { MakerRpm } from "@electron-forge/maker-rpm";
import { MakerDMG } from "@electron-forge/maker-dmg";
import { MakerZIP } from "@electron-forge/maker-zip";
// Use flora-colossus for finding all dependencies of EXTERNAL_DEPENDENCIES
// flora-colossus is maintained by MarshallOfSound (a top electron-forge contributor)
// already included as a dependency of electron-packager/galactus (so we do NOT have to add it to package.json)
// grabs nested dependencies from tree
import { Walker, DepType, type Module } from "flora-colossus";
import { VitePlugin } from "@electron-forge/plugin-vite";
import { FusesPlugin } from "@electron-forge/plugin-fuses";
import { FuseV1Options, FuseVersion } from "@electron/fuses";
import { MakerSquirrel } from "@electron-forge/maker-squirrel";
import { MakerPKG } from "@electron-forge/maker-pkg";
import { MakerAppX } from "@electron-forge/maker-appx";
import { PublisherGithub } from "@electron-forge/publisher-github";
import {
  getMsixIdentityFromEnv,
  resolveMasProvisioningProfile,
  resolveStoreTarget,
  shouldSkipCodesign,
} from "./forge.store";

// Track native module dependencies that need to be packaged
let nativeModuleDependenciesToPackage: string[] = [];

const storeTarget = resolveStoreTarget();
const skipCodesign = shouldSkipCodesign();
if (storeTarget !== "none") {
  // Bake distribution into Vite-bundled code (renderer + main). Disables self-update for store builds.
  process.env.VITE_ITRACKSY_DISTRIBUTION = storeTarget;
  process.env.ITRACKSY_DISTRIBUTION = storeTarget;
  console.log(`[forge] Store target: ${storeTarget}`);
}

/**
 * External dependencies that require special handling during Electron packaging.
 *
 * These dependencies are explicitly included in the final bundle to ensure they
 * are properly packaged and available at runtime. This is necessary because:
 *
 * 1. **Native modules** (like @libsql/darwin-x64) need to be bundled with their
 *    platform-specific binaries
 * 2. **Runtime dependencies** (like drizzle-orm, zod) are used by the main process
 *    and need to be available when the app starts
 * 3. **Electron-specific modules** (like electron-squirrel-startup) handle
 *    Windows installer integration
 *
 * This configuration is based on the solution from:
 * https://github.com/electron/forge/issues/3738
 *
 * @see {@link https://github.com/electron/forge/issues/3738|Electron Forge Issue #3738}
 */
export const EXTERNAL_DEPENDENCIES = [
  // Windows installer integration - handles Squirrel installer events
  "electron-squirrel-startup",
  // Windows-specific utilities for getting window information
  "get-windows",
  // Runtime validation library used throughout the application
  "zod",
  // SQLite client library for database operations
  "@libsql/client",
  // Platform-specific SQLite binaries for macOS ARM64
  "@libsql/darwin-x64",
  // Database ORM for type-safe database queries
  "drizzle-orm",
  // Zod integration for Drizzle ORM schema validation
  "drizzle-zod",
  // Date manipulation library for time tracking features
  "date-fns",
  // tRPC server for type-safe API communication
  "@trpc/server",
  // Electron auto-updater for handling application updates
  "update-electron-app",
  // UUID generation for unique identifiers
  "uuid",
  // Unique ID generation for database records
  "nanoid",
];

// Base packager configuration
const packagerConfig: ForgePackagerOptions = {
  // The name of the executable
  executableName: "itracksy",
  // The name of the application
  name: "itracksy",
  // Path to the application icon
  icon: process.platform === "win32" ? "./resources/icon.ico" : "./resources/icon",
  // The bundle ID for the application (MAS uses the same id unless App ID conflicts)
  appBundleId: process.env.MAS_BUNDLE_ID?.trim() || "com.itracksy.app",
  // Launch Services / Mac App Store category
  appCategoryType: "public.app-category.productivity",
  // Define custom protocols for the application
  protocols: [
    {
      name: "iTracksy",
      schemes: ["itracksy"],
    },
  ],
  // Include additional resources in the final build
  extraResource: ["./resources"],
};

// Configure macOS settings: MAS sandbox path, or Developer ID + notarization for direct downloads
if (process.platform === "darwin" || storeTarget === "mas") {
  const isMas = storeTarget === "mas";
  const entitlementsPath = path.join(
    __dirname,
    isMas ? "entitlements.mas.plist" : "entitlements.plist"
  );
  const entitlementsInheritPath = path.join(
    __dirname,
    isMas ? "entitlements.mas.inherit.plist" : "entitlements.plist"
  );
  const appleSigningIdentity =
    process.env.APPLE_SIGNING_IDENTITY && process.env.APPLE_SIGNING_IDENTITY.trim().length > 0
      ? process.env.APPLE_SIGNING_IDENTITY
      : isMas
        ? "Apple Distribution"
        : "Developer ID Application";

  // Usage strings for runtime TCC prompts (Screen Recording, Apple Events, Accessibility).
  // MAS keeps these so tracking can prompt; sandbox + review may still limit APIs.
  packagerConfig.extendInfo = {
    NSAppleEventsUsageDescription:
      "iTracksy needs access to browser applications to track website URLs for time management and productivity analysis. This helps provide detailed insights into your browsing activity.",
    NSScreenCaptureUsageDescription:
      "iTracksy uses Screen Recording permission to read window titles via the system window list so it can attribute time to the app and document you are working in. Frames are not recorded or uploaded.",
    NSAccessibilityUsageDescription:
      "iTracksy uses Accessibility permission when available to identify the focused window for accurate time tracking. Data stays on your Mac.",
    // AppleScript dictionary is Developer ID–oriented; keep false under MAS sandbox.
    NSAppleScriptEnabled: !isMas,
    OSAScriptingDefinition: "com.itracksy.app.sdef",
    LSApplicationCategoryType: "public.app-category.productivity",
  };

  if (isMas) {
    packagerConfig.platform = "mas";
    const provisioningProfile = resolveMasProvisioningProfile();
    if (provisioningProfile) {
      packagerConfig.osxSign = {
        identity: appleSigningIdentity,
        platform: "mas",
        provisioningProfile,
        optionsForFile: (filePath: string) => {
          const nested = filePath.includes(".app/");
          return {
            entitlements: nested ? entitlementsInheritPath : entitlementsPath,
            hardenedRuntime: false,
            "gatekeeper-assess": false,
            signatureFlags: undefined,
          };
        },
      };
      console.log("✅ MAS signing configured; provisioning profile:", provisioningProfile);
    } else if (skipCodesign) {
      console.log("⚠️  MAS unsigned/ad-hoc package (MAS_SKIP_SIGN=1 or no profile)");
      packagerConfig.osxSign = false as unknown as ForgePackagerOptions["osxSign"];
    } else {
      console.log(
        "⚠️  MAS build without provisioning profile — set MAS_PROVISIONING_PROFILE or store/embedded.provisionprofile"
      );
      packagerConfig.osxSign = {
        identity: appleSigningIdentity,
        platform: "mas",
        optionsForFile: (filePath: string) => {
          const nested = filePath.includes(".app/");
          return {
            entitlements: nested ? entitlementsInheritPath : entitlementsPath,
            hardenedRuntime: false,
            "gatekeeper-assess": false,
          };
        },
      };
    }
    // MAS submission does not use Developer ID notarization.
  } else if (!skipCodesign) {
    // Hardened runtime + Developer ID; notarize in production when credentials are present
    if (process.env["NODE_ENV"] === "production") {
      packagerConfig.osxSign = {
        optionsForFile: () => ({
          identity: appleSigningIdentity,
          entitlements: entitlementsPath,
          "entitlements-inherit": entitlementsInheritPath,
          hardenedRuntime: true,
          "gatekeeper-assess": false,
          type: "distribution",
        }),
      };

      const appleId = process.env.APPLE_ID;
      const appleIdPassword = process.env.APPLE_ID_PASSWORD;
      const teamId = process.env.APPLE_TEAM_ID;

      if (appleId && appleIdPassword && teamId) {
        packagerConfig.osxNotarize = {
          //@ts-ignore
          tool: "notarytool",
          appleId: appleId,
          appleIdPassword: appleIdPassword,
          teamId: teamId,
        };
        console.log("✅ Notarization configured with Apple ID:", appleId);
      } else {
        console.log("⚠️  Skipping notarization - missing Apple Developer credentials");
        console.log("   APPLE_ID:", appleId ? "✓" : "✗");
        console.log("   APPLE_ID_PASSWORD:", appleIdPassword ? "✓" : "✗");
        console.log("   APPLE_TEAM_ID:", teamId ? "✓" : "✗");
      }
    } else {
      packagerConfig.osxSign = {
        optionsForFile: () => ({
          identity: appleSigningIdentity,
          entitlements: entitlementsPath,
          "entitlements-inherit": entitlementsInheritPath,
          hardenedRuntime: true,
          "gatekeeper-assess": false,
        }),
      };
    }
  }
}

const makers: ForgeConfig["makers"] = (() => {
  if (storeTarget === "mas") {
    if (skipCodesign) {
      // Unsigned smoke: produce a zip of the MAS .app (Transporter needs a signed .pkg).
      console.log("⚠️  MAS_SKIP_SIGN set — using ZIP maker instead of signed PKG");
      return [new MakerZIP({})];
    }
    return [
      new MakerPKG({
        // Mac Installer Distribution identity (not Apple Distribution / Application)
        identity: process.env.APPLE_INSTALLER_IDENTITY || undefined,
      }),
    ];
  }

  if (storeTarget === "msix") {
    const identity = getMsixIdentityFromEnv();
    return [
      new MakerAppX({
        // Placeholder identity fields — override via env (see store/msix.identity.example.env)
        packageName: identity.name,
        packageDisplayName: identity.packageDisplayName,
        packageDescription:
          "A productivity app that tracks time, boosts focus, and provides insights into work habits.",
        publisher: identity.publisher,
        makeVersionWinStoreCompatible: true,
        ...(process.env.WINDOWS_STORE_DEV_CERT
          ? {
              devCert: process.env.WINDOWS_STORE_DEV_CERT,
              certPass: process.env.WINDOWS_STORE_DEV_CERT_PASSWORD || "",
            }
          : {}),
        makeappxParams: [],
        // maker-appx typings omit publisherDisplayName; Store rejects "Reserved"
        ...( {
          publisherDisplayName: identity.publisherDisplayName,
        } as Record<string, string>),
      }),
    ];
  }

  if (process.platform === "darwin") {
    return [
      new MakerDMG({
        icon: path.resolve(__dirname, "resources", "icon.icns"),
        format: "ULFO", // Use a different format that works better with permissions
        overwrite: true,
      }),
      new MakerZIP({
        // Generate ZIP files required by update.electronjs.org
        // Must match pattern: .*-(mac|darwin|osx).*.zip
        // This will create ZIP files for macOS builds
        // Note: MakerZIP works with all platforms, so it should create ZIP files
      }),
    ];
  }

  if (process.platform === "win32") {
    return [
      new MakerSquirrel({
        setupIcon: path.resolve(__dirname, "resources", "icon.ico"),
        iconUrl: "https://raw.githubusercontent.com/itracksy/itracksy/main/resources/icon.ico",
        loadingGif: path.resolve(__dirname, "resources", "icon_64x64.png"),
      }),
      new MakerZIP({}),
    ];
  }

  return [new MakerDeb({}), new MakerRpm({}), new MakerZIP({})];
})();

// Main Electron Forge configuration
const config: ForgeConfig = {
  // Hooks for custom build steps
  hooks: {
    // Pre-package hook to gather native module dependencies
    prePackage: async () => {
      const projectRoot = normalize(__dirname);
      const getExternalNestedDependencies = async (
        nodeModuleNames: string[],
        includeNestedDeps = true
      ) => {
        const foundModules = new Set(nodeModuleNames);
        if (includeNestedDeps) {
          for (const external of nodeModuleNames) {
            type MyPublicClass<T> = {
              [P in keyof T]: T[P];
            };
            type MyPublicWalker = MyPublicClass<Walker> & {
              modules: Module[];
              walkDependenciesForModule: (moduleRoot: string, depType: DepType) => Promise<void>;
            };
            const moduleRoot = join(projectRoot, "node_modules", external);
            const walker = new Walker(moduleRoot) as unknown as MyPublicWalker;
            walker.modules = [];
            await walker.walkDependenciesForModule(moduleRoot, DepType.PROD);
            walker.modules
              .filter((dep) => (dep.nativeModuleType as number) === DepType.PROD)
              // for a package like '@realm/fetch', need to split the path and just take the first part
              .map((dep) => dep.name.split("/")[0])
              .forEach((name) => foundModules.add(name));
          }
        }
        return foundModules;
      };
      const nativeModuleDependencies = await getExternalNestedDependencies(EXTERNAL_DEPENDENCIES);
      nativeModuleDependenciesToPackage = Array.from(nativeModuleDependencies);
    },
    // Post-package hook to remove empty directories
    packageAfterPrune: async (_forgeConfig, buildPath) => {
      function getItemsFromFolder(
        path: string,
        totalCollection: {
          path: string;
          type: "directory" | "file";
          empty: boolean;
        }[] = []
      ) {
        try {
          const normalizedPath = normalize(path);
          const childItems = readdirSync(normalizedPath);
          const getItemStats = statSync(normalizedPath);
          if (getItemStats.isDirectory()) {
            totalCollection.push({
              path: normalizedPath,
              type: "directory",
              empty: childItems.length === 0,
            });
          }
          childItems.forEach((childItem) => {
            const childItemNormalizedPath = join(normalizedPath, childItem);
            const childItemStats = statSync(childItemNormalizedPath);
            if (childItemStats.isDirectory()) {
              getItemsFromFolder(childItemNormalizedPath, totalCollection);
            } else {
              totalCollection.push({
                path: childItemNormalizedPath,
                type: "file",
                empty: false,
              });
            }
          });
        } catch {
          return;
        }
        return totalCollection;
      }

      const getItems = getItemsFromFolder(buildPath) ?? [];
      for (const item of getItems) {
        const DELETE_EMPTY_DIRECTORIES = true;
        if (item.empty === true) {
          if (DELETE_EMPTY_DIRECTORIES) {
            const pathToDelete = normalize(item.path);
            // one last check to make sure it is a directory and is empty
            const stats = statSync(pathToDelete);
            if (!stats.isDirectory()) {
              // SKIPPING DELETION: pathToDelete is not a directory
              return;
            }
            const childItems = readdirSync(pathToDelete);
            if (childItems.length !== 0) {
              // SKIPPING DELETION: pathToDelete is not empty
              return;
            }
            rmdirSync(pathToDelete);
          }
        }
      }
    },
  },
  // Packager configuration
  packagerConfig: {
    ...packagerConfig,
    // Enable pruning of unnecessary files
    prune: true,
    // Unpack *.node files from the asar archive
    asar: { unpack: "*.node" },
    // Add drizzle folder to extraResource
    extraResource: ["./resources", "drizzle"],
    // Ignore files that match the following conditions
    ignore: (file) => {
      const filePath = file.toLowerCase();
      const KEEP_FILE = {
        keep: false,
        log: true,
      };
      // NOTE: must return false for empty string or nothing will be packaged
      if (filePath === "") KEEP_FILE.keep = true;
      if (!KEEP_FILE.keep && filePath === "/package.json") KEEP_FILE.keep = true;
      if (!KEEP_FILE.keep && filePath === "/node_modules") KEEP_FILE.keep = true;
      if (!KEEP_FILE.keep && filePath === "/.vite") KEEP_FILE.keep = true;
      if (!KEEP_FILE.keep && filePath.startsWith("/.vite/")) KEEP_FILE.keep = true;
      if (!KEEP_FILE.keep && filePath.startsWith("/node_modules/")) {
        // check if matches any of the external dependencies
        for (const dep of nativeModuleDependenciesToPackage) {
          if (filePath === `/node_modules/${dep}/` || filePath === `/node_modules/${dep}`) {
            KEEP_FILE.keep = true;
            break;
          }
          if (filePath === `/node_modules/${dep}/package.json`) {
            KEEP_FILE.keep = true;
            break;
          }
          if (filePath.startsWith(`/node_modules/${dep}/`)) {
            KEEP_FILE.keep = true;
            KEEP_FILE.log = false;
            break;
          }
        }
      }
      if (KEEP_FILE.keep) {
        if (KEEP_FILE.log) console.log("Keeping:", file);
        return false;
      }
      return true;
    },

    // if applicable, your other config / options / app info

    // Overwrite existing build files
    overwrite: true,

    // osxSign: {
    //   // if applicable, your codesigning configuration here
    // },

    // osxNotarize: {
    //   // if applicable, your notarization configuration here
    // },
  },
  // Rebuild configuration
  rebuildConfig: {},
  // Makers for different platforms
  makers,
  // Publishers for different platforms

  publishers: [
    new PublisherGithub({
      repository: {
        owner: "itracksy",
        name: "itracksy",
      },
      prerelease: false,
      draft: process.env.GITHUB_RELEASE_DRAFT === "true",
    }),
  ],
  // Plugins for custom build steps
  plugins: [
    new VitePlugin({
      // `build` can specify multiple entry builds, which can be Main process, Preload scripts, Worker process, etc.
      // If you are familiar with Vite configuration, it will look really familiar.
      build: [
        {
          // `entry` is just an alias for `build.lib.entry` in the corresponding file of `config`.
          entry: "src/main.ts",
          config: "vite.main.config.ts",
        },
        {
          entry: "src/preload.ts",
          config: "vite.preload.config.ts",
        },
        {
          entry: "src/preload/notification.ts",
          config: "vite.notification-preload.config.ts",
        },
        {
          entry: "src/preload/blocking-notification.ts",
          config: "vite.blocking-notification-preload.config.ts",
        },
        {
          entry: "src/preload/clock.ts",
          config: "vite.clock-preload.config.ts",
        },
      ],
      renderer: [
        {
          name: "main_window",
          config: "vite.renderer.config.ts",
        },
        {
          name: "notification_window",
          config: "vite.notification.config.ts",
        },
        {
          name: "blocking_notification_window",
          config: "vite.blocking-notification.config.ts",
        },
        {
          name: "clock_window",
          config: "vite.clock.config.ts",
        },
      ],
    }),
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};

export default config;
