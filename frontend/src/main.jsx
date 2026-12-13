import { StrictMode } from 'react'
import ReactDOM from 'react-dom/client'

// Bootstrap 5 — CSS first, then Icons, then ScriptVision styles LAST.
import 'bootstrap/dist/css/bootstrap.min.css'
import 'bootstrap-icons/font/bootstrap-icons.css'

// Bootstrap JS bundle (Modals, Dropdowns, Offcanvas, Toasts)
import 'bootstrap/dist/js/bootstrap.bundle.min.js'

// ScriptVision styles
import './styles/variables.css'
import './styles/global.css'
import './styles/components.css'
import './styles/cinematic.css' // cinematic landing language
import './styles/loading.css'

import { initTheme } from './services/themeService'
import App from './App.jsx'

// Apply the saved theme (light / dark / system) BEFORE the first render.
initTheme()

ReactDOM.createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
