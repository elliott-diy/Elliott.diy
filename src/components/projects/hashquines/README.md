# Hashquine gallery

The project route is `/projects/hashquines/`. Add a specimen in `entries.ts` and place the exact original under `public/hashquines/`. Record its independently calculated SHA-256 (lowercase hex), exact byte count, dimensions and format.

Use `kind: 'image'` for SVG, WebP, PNG, etc., or `kind: 'video'` for MP4 (the gallery uses native controls and does not autoplay). Set `preview` to a smaller image or video poster if necessary. For very large images, `hashDetail` adds a button to display a decoded crop without decoding the huge original in the browser.

Previews are never used for the download. Do not resize, optimize, transcode or otherwise modify an original hashquine; the hash changes if its bytes change.

Verify originals and preview paths with:

```sh
node --experimental-strip-types scripts/check-hashquines.mjs
```
