import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // morphkit is linked from ../morphkit: make it use Forma's React.
  resolve: { dedupe: ['react', 'react-dom'] },
  build: {
    target: 'es2022',
    // morphkit relies on native light-dark(), @layer and @property: keep them unpolyfilled.
    cssTarget: ['chrome123', 'edge123', 'firefox120', 'safari17.5'],
    chunkSizeWarningLimit: 4000,
  },
  optimizeDeps: { exclude: ['@dimforge/rapier3d-compat'] },
})
