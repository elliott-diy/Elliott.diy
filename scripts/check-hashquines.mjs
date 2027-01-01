import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { hashquines } from '../src/components/projects/hashquines/entries.ts'

const publicDir = new URL('../public/hashquines/', import.meta.url)
assert.deepEqual(readdirSync(publicDir).sort(), hashquines.map(entry => entry.filename).sort(), 'Only original hashquine files belong in the public gallery directory')
for (const entry of hashquines) {
    const original = readFileSync(new URL(entry.filename, publicDir))
    assert.equal(original.length, entry.bytes, `${entry.title}: original byte count`)
    assert.equal(createHash('sha256').update(original).digest('hex'), entry.sha256, `${entry.title}: original SHA-256`)
    console.log(`${entry.title}: original verified`)
}
