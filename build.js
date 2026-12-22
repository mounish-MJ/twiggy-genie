import { build } from 'esbuild'
import { copyFileSync } from 'node:fs'
for (const name of ['bricolage-grotesque', 'dm-sans'])
  copyFileSync(
    'node_modules/@fontsource-variable/' + name + '/files/' + name + '-latin-wght-normal.woff2',
    'public/' + name + '.woff2',
  )
await build({
  entryPoints: ['web/main.js'],
  bundle: true,
  minify: true,
  outfile: 'public/app.js',
  format: 'esm',
})

await import('./speech-model.js')
