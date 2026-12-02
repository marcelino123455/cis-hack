import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadEnvFile } from 'node:process'
import { serve } from '@hono/node-server'
import { createApp } from './app.js'

const serverDir = fileURLToPath(new URL('../', import.meta.url))
const envFile = join(serverDir, '.env')
if (existsSync(envFile)) loadEnvFile(envFile)

const app = createApp()
const port = Number(process.env.PORT ?? 8787)
serve({ fetch: app.fetch, port }, ({ port: listeningPort }) => {
  const web = process.env.VATIO_WEB_URL || 'http://localhost:5173'
  console.log(`Vatio · API escucha en http://localhost:${listeningPort} (aquí no hay pantalla)`)
  console.log(`Vatio · abre la aplicación en ${web}`)
})
