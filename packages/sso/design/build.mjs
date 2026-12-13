import { execFileSync } from 'node:child_process'
import { build } from 'vite'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('.', import.meta.url))
execFileSync(
  process.execPath,
  [
    fileURLToPath(
      new URL('../../../node_modules/.bin/tailwindcss', import.meta.url),
    ),
    '-i',
    'index.css',
    '-o',
    'compiled.css',
    '--minify',
  ],
  { cwd: root, stdio: 'inherit' },
)
await build({
  root,
  base: '/design/',
  esbuild: { jsx: 'automatic' },
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: '../public/design',
    emptyOutDir: true,
    rollupOptions: {
      input: root + 'entry.tsx',
      output: {
        entryFileNames: 'app.js',
        assetFileNames: (asset) =>
          asset.names?.some((n) => n.endsWith('.css'))
            ? 'app.css'
            : '[name][extname]',
      },
    },
  },
})

const { copyFileSync } = await import('node:fs')
copyFileSync(root + 'favicon.png', root + '../public/design/favicon.png')
