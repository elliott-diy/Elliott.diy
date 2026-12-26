# Updating the challenge data

From the repository root (Node 22 or newer), run:

```sh
node scripts/pack-tims-challenges.mjs /path/to/new-challenges.json
```

Commit the resulting `challenges.dat`. Do not commit the plaintext export;
the build prerenders the initial level and the browser lazily loads and decodes
the packed asset for searches. The format is gzip-compressed JSON encrypted
with AES-GCM and represented as Base64 (version prefix, 12-byte random nonce,
ciphertext and authentication tag).

This deters basic JSON scrapers only. The key is deliberately public so the
static site can decode the data. Prior Git history and cached older assets may
still contain plaintext.
