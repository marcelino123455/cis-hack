/**
 * Punto de entrada de la API en Vercel: reutiliza exactamente la misma app Hono del servidor (server/src/app.ts).
 * En local sigue mandando server/src/index.ts (npm run dev); este archivo solo se usa al desplegar.
 * vercel.json reescribe /api/* hacia aquí, así la web llama a /api/... en el mismo dominio, igual que con el proxy de Vite.
 */
import { createApp } from '../server/src/app.js'

export default createApp()
