import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type Plugin } from 'vite'
import { fileURLToPath } from 'node:url'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const shared = fileURLToPath(new URL('../shared', import.meta.url))
const dataRoot = fileURLToPath(new URL('../data', import.meta.url))
// VATIO_DATASET=sample fuerza el dataset anonimizado (capturas/demos públicas); VATIO_API cambia el servidor del agente.
const forcedDataset = process.env.VATIO_DATASET === 'sample' ? 'sample' : null
const apiTarget = process.env.VATIO_API ?? 'http://localhost:8787'

/** Sirve /api/data/*.json y /api/health directo desde disco (data/processed → data/sample) para que la web
 *  funcione aunque el servidor del agente no esté levantado. /api/chat y /api/simulate sí van al servidor (proxy). */
function dataFallback(): Plugin {
  const dir = () => forcedDataset ?? (existsSync(join(dataRoot, 'processed', 'summary.json')) ? 'processed' : 'sample')
  return {
    name: 'vatio-data-fallback',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0]
        const m = url.match(/^\/api\/data\/([a-z0-9-]+)$/)
        if (m) {
          const f = join(dataRoot, dir(), `${m[1]}.json`)
          if (existsSync(f)) {
            res.setHeader('content-type', 'application/json')
            res.end(readFileSync(f))
            return
          }
          res.statusCode = 404
          res.end(JSON.stringify({ error: `no existe ${m[1]}.json` }))
          return
        }
        if (url === '/api/health' && !process.env.VATIO_SERVER_UP) {
          // Se intenta el servidor real primero; si no responde, este fallback contesta.
          fetch(apiTarget + '/api/health').then((r) => r.text()).then((t) => {
            res.setHeader('content-type', 'application/json'); res.end(t)
          }).catch(() => {
            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify({ ok: true, llm: 'offline', dataset: dir() }))
          })
          return
        }
        next()
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), dataFallback()],
  resolve: { alias: { '@shared': shared } },
  server: {
    port: 5173,
    fs: { allow: ['..'] },
    proxy: { '/api': { target: apiTarget, changeOrigin: true } },
  },
  build: { chunkSizeWarningLimit: 1500 },
})
