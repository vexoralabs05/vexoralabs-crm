import { copyFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
const root = process.cwd()
const publicDir = resolve(root, 'public')
await mkdir(publicDir, { recursive: true })
for (const filename of ['vex.jpg', 'bg.jpeg', 'profile-photo-01.jpg', 'profile-photo-02.jpg', 'vex-logo.webp', 'bg-desktop.webp', 'bg-mobile.webp']) {
  await copyFile(resolve(root, filename), resolve(publicDir, filename))
}
console.log('VEXORA logo, background and profile photo assets copied.')
