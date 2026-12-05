import sharp from 'sharp'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'build', 'icon.svg')

mkdirSync(join(root, 'build'), { recursive: true })

for (const size of [1024, 512, 256, 128, 64, 32, 16]) {
  const target = size === 1024 ? join(root, 'build', 'icon.png') : join(root, 'build', 'icons', `${size}x${size}.png`)
  mkdirSync(dirname(target), { recursive: true })
  await sharp(source, { density: 384 }).resize(size, size).png().toFile(target)
  console.log(`icon ${size}x${size} -> ${target.replace(root + '\\', '').replace(root + '/', '')}`)
}

// Windows installer + app icon: ICO container with PNG frames.
const icoFrames = [256, 128, 64, 48, 32, 16]
const icoBuffers = []
for (const size of icoFrames) {
  const buffer = await sharp(source, { density: 384 }).resize(size, size).png().toBuffer()
  icoBuffers.push({ size, buffer })
}
const header = Buffer.alloc(6 + icoBuffers.length * 16)
header.writeUInt16LE(0, 0)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(icoBuffers.length, 4)
let offset = header.length
const entries = []
for (const [index, frame] of icoBuffers.entries()) {
  const entry = Buffer.alloc(16)
  entry.writeUInt8(frame.size >= 256 ? 0 : frame.size, 0)
  entry.writeUInt8(frame.size >= 256 ? 0 : frame.size, 1)
  entry.writeUInt8(0, 2)
  entry.writeUInt8(0, 3)
  entry.writeUInt16LE(1, 4)
  entry.writeUInt16LE(32, 6)
  entry.writeUInt32LE(frame.buffer.length, 8)
  entry.writeUInt32LE(offset, 12)
  offset += frame.buffer.length
  entries.push(entry)
}
const { writeFileSync } = await import('node:fs')
writeFileSync(join(root, 'build', 'icon.ico'), Buffer.concat([header, ...entries, ...icoBuffers.map((f) => f.buffer)]))
console.log('icon.ico written (256px PNG frames)')
