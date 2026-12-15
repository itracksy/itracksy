# Store packaging placeholders

- **Mac App Store**: put your downloaded provisioning profile at
  `store/embedded.provisionprofile` (gitignored) or set
  `MAS_PROVISIONING_PROFILE` to its absolute path.
- **Microsoft Store**: copy `msix.identity.example.env` values into your shell
  or CI secrets. Do not commit real Publisher CN strings if you treat them as
  sensitive; identity Name / PublisherDisplayName are usually public.

See [docs/STORE_PUBLISHING.md](../docs/STORE_PUBLISHING.md).
