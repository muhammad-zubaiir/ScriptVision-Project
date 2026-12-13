import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

const DEFAULT_TITLE = 'ScriptVision — Script to Storyboard'

const STATIC_TITLES = {
  '/': DEFAULT_TITLE,
  '/login': 'Sign In · ScriptVision',
  '/register': 'Create Account · ScriptVision',
  '/dashboard': 'Your Projects · ScriptVision',
  '/create-project': 'Create a New Story · ScriptVision',
  '/scene-analysis': 'Analyzing Your Story · ScriptVision',
  '/scene-review': 'Review Your Scenes · ScriptVision',
  '/image-generation': 'Creating Your Storyboard · ScriptVision',
  '/settings': 'Settings · ScriptVision',
}

const PREFIX_TITLES = [
  { prefix: '/storyboard/', title: 'Storyboard · ScriptVision' },
  { prefix: '/scene/', title: 'Scene Editor · ScriptVision' },
]

/**
 * Keeps the browser tab title in sync with the current route.
 * Rendered once inside <BrowserRouter> (see App.jsx).
 */
function PageTitle() {
  const { pathname } = useLocation()

  useEffect(() => {
    const dynamic = PREFIX_TITLES.find((entry) => pathname.startsWith(entry.prefix))
    document.title = STATIC_TITLES[pathname] || (dynamic ? dynamic.title : DEFAULT_TITLE)
  }, [pathname])

  return null
}

export default PageTitle