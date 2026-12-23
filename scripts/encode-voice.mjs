// Run on macOS after render-voice.mjs. Re-encode only changed phrases.
import { execFileSync } from 'node:child_process'
import { readdirSync, statSync, existsSync } from 'node:fs'
const dir = 'public/voice/menu'
for (const file of readdirSync(dir).filter((f) => f.endsWith('.wav'))) {
  const source = dir + '/' + file
  const dest = source.replace(/\.wav$/, '.m4a')
  if (!existsSync(dest) || statSync(dest).mtimeMs < statSync(source).mtimeMs) {
    execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '56000', source, dest])
  }
}
