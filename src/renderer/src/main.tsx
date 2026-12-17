import { createRoot } from 'react-dom/client'
import '@fontsource/caveat/500.css'
import '@fontsource/caveat/700.css'
// Caveat has no Arabic: Aref Ruqaa (everyday Ruqʿah handwriting) writes Arabic in the sketchbook style.
import '@fontsource/aref-ruqaa/arabic-400.css'
import '@fontsource/aref-ruqaa/arabic-700.css'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/jetbrains-mono/400.css'
import './theme/theme.css'
import { Router } from './router'

createRoot(document.getElementById('root')!).render(<Router />)
