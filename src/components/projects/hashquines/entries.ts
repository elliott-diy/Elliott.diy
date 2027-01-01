export type Hashquine = {
    id: string
    title: string
    format: string
    description: string
    filename: string
    sha256: string
    bytes: number
    dimensions: string
    kind: 'image' | 'video'
    /** Warning shown before the browser is allowed to load the original. */
    renderWarning: string
    /** Native-resolution bottom-right region, viewed using CSS on the original image. */
    hashZoom?: { imageWidth: number; width: number; height: number }
    duration?: string
}

export const assetRoot = '/hashquines/'

// Keep the digest and byte count tied to the exact, unmodified download.
// The gallery renders these original files directly, without substitute assets.
export const hashquines: Hashquine[] = [
    {
        id: 'webp',
        title: 'WebP hashquine',
        format: 'WebP',
        description: 'A lossless WebP whose decoding operations compute SHA-256 and render the resulting digest in the bottom-right corner of the image.',
        filename: 'hashme.webp',
        sha256: '293faec7c7aa10aaaef58247540090ec7831764244b8206318e6ed335952e7ab',
        bytes: 221040,
        dimensions: '16,384 × 16,384',
        kind: 'image',
        hashZoom: { imageWidth: 16384, width: 584, height: 64 },
        renderWarning: 'This 268 MP image can use over 1 GB of memory, may freeze a browser during decoding, and may not render on mobile devices. A desktop browser is recommended.',
    },
    {
        id: 'svg',
        title: 'SVG hashquine',
        format: 'SVG',
        description: 'An SVG that uses CSS calculations to display the SHA-256 hash of the file itself. Render it in a browser with modern CSS support.',
        filename: 'hashme.svg',
        sha256: '8b781bb56c2eea04eaa05228c5b35efab1c9bf590e87f019c09633023d561d5c',
        bytes: 552421,
        dimensions: '408 × 220',
        kind: 'image',
        renderWarning: 'Rendering the original SVG requires intensive CSS calculations and browser support for modern CSS features. It may be slow or display incorrectly in some browsers.',
    },
    {
        id: 'mp4',
        title: 'MP4 hashquine',
        format: 'MP4',
        description: 'A three-second H.264 video that displays its own SHA-256 digest as an eight-by-eight grid of hexadecimal digits.',
        filename: 'sha256-mp4-hashquine-square-fast.mp4',
        sha256: '3e43f3ec39ed3ed0b6892cfd7931fefd082a93a5a3aceda85a683ee445ad9046',
        bytes: 7283169,
        dimensions: '320 × 288',
        kind: 'video',
        duration: '3 seconds',
        renderWarning: 'This video contains 14,206 frames in three seconds. Playback of the original can be CPU-intensive or unsupported by some players.',
    },
]
