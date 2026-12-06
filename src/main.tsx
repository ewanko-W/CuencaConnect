import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider, createBrowserRouter } from 'react-router-dom'
import './i18n'
import { LanguageSync } from './components/i18n/LanguageSync'
import { AuthProvider } from './lib/auth/AuthProvider'
import { registerServiceWorker } from './pwa/registerServiceWorker'
import { routes } from './router'
import './index.css'

const router = createBrowserRouter(routes)

registerServiceWorker()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <LanguageSync />
      <RouterProvider router={router} />
    </AuthProvider>
  </StrictMode>,
)
