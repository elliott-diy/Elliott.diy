import { readFile, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { challengeKey, format, decodeChallenges } from '../src/components/projects/tim-hortons/challenge-data.mjs'

const input = process.argv[2]
if (!input) {
    console.error('Usage: node scripts/pack-tims-challenges.mjs <path-to-challenges.json>')
    process.exit(1)
}

const challenges = JSON.parse(await readFile(input, 'utf8'))
if (!Array.isArray(challenges) || !challenges.length) throw new Error('Expected a nonempty challenge array')
const json = JSON.stringify(challenges)
const iv = crypto.getRandomValues(new Uint8Array(12))
const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await challengeKey(),
    gzipSync(json),
)
const packed = format + Buffer.concat([iv, new Uint8Array(ciphertext)]).toString('base64') + '\n'

// Check the exact shared decoder before replacing the deployable asset.
if (JSON.stringify(await decodeChallenges(packed)) !== json) throw new Error('Challenge round-trip failed')
await writeFile(new URL('../src/components/projects/tim-hortons/challenges.dat', import.meta.url), packed)
console.log(`Packed ${challenges.length} challenges (${Buffer.byteLength(packed)} bytes)`)
