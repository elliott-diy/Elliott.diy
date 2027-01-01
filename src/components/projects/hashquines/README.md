# Hashquine gallery

The project route is `/projects/hashquines/`. Add a specimen in `entries.ts` and place the exact original under `public/hashquines/`. Record its independently calculated SHA-256 (lowercase hex), exact byte count, dimensions and format.

Use `kind: 'image'` for SVG, WebP, PNG, etc., or `kind: 'video'` for MP4. Each specimen requires a `renderWarning` describing any CPU, memory, or browser compatibility issues. The native image or video element receives its source only after visitors explicitly choose to render it. Unload removes the source; downloads always use the exact original.

For a large image with its digest in the bottom-right, `hashZoom` defines the original image width plus the native-pixel width and height of the bottom-right region. Zoom uses CSS clipping and scaling on the same original image element, not a generated crop.

Do not create screenshots, poster images, thumbnails or substitute renders for the gallery. Do not resize, optimize, transcode or otherwise modify an original hashquine; the hash changes if its bytes change.

Verify that the public directory contains only the original files and that their bytes match the recorded digests:

```sh
node --experimental-strip-types scripts/check-hashquines.mjs
```
