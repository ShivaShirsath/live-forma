import { createRoot } from 'react-dom/client'
import '@shivashirsath/morphkit/css'
import '@shivashirsath/assistant/css'
import './theme/clay3d.css'
import './styles.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(<App />)
