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
        description: 'A lossless WebP that computes its own SHA-256 hash during decoding. The hash is in the bottom-right corner.',
        filename: 'hashme.webp',
        sha256: '293faec7c7aa10aaaef58247540090ec7831764244b8206318e6ed335952e7ab',
        bytes: 221040,
        dimensions: '16,384 × 16,384',
        kind: 'image',
        hashZoom: { imageWidth: 16384, width: 584, height: 64 },
        renderWarning: 'The image is 268 MP and can use over 1 GB of memory. It may freeze or fail to render on mobile.',
    },
    {
        id: 'svg',
        title: 'SVG hashquine',
        format: 'SVG',
        description: 'An SVG that computes and displays its own SHA-256 hash using CSS.',
        filename: 'hashme.svg',
        sha256: '8b781bb56c2eea04eaa05228c5b35efab1c9bf590e87f019c09633023d561d5c',
        bytes: 552421,
        dimensions: '408 × 220',
        kind: 'image',
        renderWarning: 'Requires modern CSS support and can be slow to render.',
    },
    {
        id: 'mp4',
        title: 'MP4 hashquine',
        format: 'MP4',
        description: 'An H.264 video that displays its own SHA-256 hash as an 8 × 8 grid.',
        filename: 'sha256-mp4-hashquine-square-fast.mp4',
        sha256: '3e43f3ec39ed3ed0b6892cfd7931fefd082a93a5a3aceda85a683ee445ad9046',
        bytes: 7283169,
        dimensions: '320 × 288',
        kind: 'video',
        duration: '3 seconds',
        renderWarning: 'The video contains 14,206 frames and may be CPU-intensive or unsupported by some players.',
    },
]
