# Store packaging placeholders (Microsoft Store only)

Mac is distributed via GitHub Releases (Developer ID + notarization), not the Mac App Store.

For MSIX: copy values from Partner Center into your shell or CI secrets using
`msix.identity.example.env` as a template. Do not commit real Publisher CN strings
if you treat them as sensitive.

See [docs/STORE_PUBLISHING.md](../docs/STORE_PUBLISHING.md).
