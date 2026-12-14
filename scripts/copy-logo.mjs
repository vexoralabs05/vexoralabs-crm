import { copyFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
const root = process.cwd()
const source = resolve(root, 'vex.jpg')
const publicDir = resolve(root, 'public')
await mkdir(publicDir, { recursive: true })
await copyFile(source, resolve(publicDir, 'vex.jpg'))
console.log('VEXORA logo copied to public/vex.jpg')
