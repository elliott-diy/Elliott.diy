// The key is intentionally public. This is a scrape deterrent, not access control.
const passphrase = 'elliott.diy/tims-solver/challenges/v1'
export const format = 'tims1:'

export async function challengeKey() {
    const key = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(passphrase))
    return crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

/**
 * Decode the same packed dataset in Astro's build and in the browser.
 * @param {string} packed
 * @returns {Promise<import('./solver.ts').Challenge[]>}
 */
export async function decodeChallenges(packed) {
    if (!packed.startsWith(format)) throw new Error('Invalid challenge data format')
    const bytes = Uint8Array.from(atob(packed.slice(format.length).trim()), char => char.charCodeAt(0))
    if (bytes.length < 28) throw new Error('Truncated challenge data')
    const compressed = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: bytes.slice(0, 12) },
        await challengeKey(),
        bytes.slice(12),
    )
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))
    const challenges = await new Response(stream).json()
    if (!Array.isArray(challenges) || !challenges.length) throw new Error('Invalid challenge data')
    return challenges
}
