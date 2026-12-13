import { BrowserRouter } from 'react-router-dom'
import { ToastProvider } from './components/common/Toast'
import PageTitle from './components/common/PageTitle'
import AppRoutes from './routes/AppRoutes'

/**
 * App root — router wrapped in the ToastProvider so every page
 * can call useToast(); PageTitle keeps the tab title in sync.
 * (Theme is initialised in main.jsx before the first render —
 * the app is dark-only.)
 */
function App() {
  return (
    <ToastProvider>
      <BrowserRouter>
        <PageTitle />
        <AppRoutes />
      </BrowserRouter>
    </ToastProvider>
  )
}

export default App
