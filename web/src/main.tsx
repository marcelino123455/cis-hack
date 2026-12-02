import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'

// Ruta /bi → tablero de BI (módulo independiente, se carga aparte). Cualquier otra ruta → edificio 3D.
const BiApp = lazy(() => import('./bi/BiApp'))
const isBi = window.location.pathname.startsWith('/bi')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isBi ? <Suspense fallback={null}><BiApp /></Suspense> : <App />}
  </StrictMode>,
)
