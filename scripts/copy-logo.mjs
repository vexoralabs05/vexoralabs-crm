import { copyFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
const root = process.cwd()
const publicDir = resolve(root, 'public')
await mkdir(publicDir, { recursive: true })
for (const filename of ['vex.jpg', 'bg.jpeg', 'shenol.jpg', 'thenul.jpg']) {
  await copyFile(resolve(root, filename), resolve(publicDir, filename))
}
console.log('VEXORA logo, background and CEO profile photos copied to public assets.')
