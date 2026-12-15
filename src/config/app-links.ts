// Direct-download links from GitHub Releases (not used for store builds).
import { GITHUB_RELEASES } from "./app-urls";

export const buildAppLinks = (version: string) => ({
  windows: `https://github.com/itracksy/itracksy/releases/download/v${version}/itracksy-${version}.Setup.exe`,
  macos: `https://github.com/itracksy/itracksy/releases/download/v${version}/itracksy-${version}-arm64.dmg`,
  linux: `https://github.com/itracksy/itracksy/releases/download/v${version}/itracksy_${version}_amd64.deb`,
  releases: GITHUB_RELEASES,
  macosIntel: `https://github.com/itracksy/itracksy/releases/download/v${version}/itracksy-${version}-x64.dmg`,
  linuxRpm: `https://github.com/itracksy/itracksy/releases/download/v${version}/itracksy-${version}-1.x86_64.rpm`,
});
