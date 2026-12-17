import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

/** Serves the Vercel function in api/ during `vite dev`, so the Generate dialog works locally too. */
function devApi(env) {
  return {
    name: 'forma-dev-api',
    apply: 'serve',
    configureServer(server) {
      // GEMINI_API_KEY etc. from .env.local: server side only, never bundled into the page.
      for (const [k, v] of Object.entries(env)) if (!(k in process.env)) process.env[k] = v
      server.middlewares.use('/api/generate', async (req, res) => {
        try {
          const mod = await server.ssrLoadModule('/api/generate.js')
          const handler = mod[req.method]
          if (!handler) {
            res.statusCode = 405
            return res.end()
          }
          const chunks = []
          for await (const c of req) chunks.push(c)
          const request = new Request(`http://localhost${req.originalUrl}`, {
            method: req.method,
            headers: { 'content-type': req.headers['content-type'] ?? 'application/json', 'x-real-ip': req.socket.remoteAddress ?? 'local' },
            body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks),
          })
          const response = await handler(request)
          res.statusCode = response.status
          response.headers.forEach((v, k) => res.setHeader(k, v))
          // Pass streamed replies through as they arrive, like Vercel does.
          if (response.body) for await (const chunk of response.body) res.write(chunk)
          res.end()
        } catch (err) {
          console.error(err)
          res.statusCode = 500
          res.end(JSON.stringify({ error: err.message }))
        }
      })
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), devApi(loadEnv(mode, process.cwd(), ''))],
  // morphkit is linked from ../morphkit: make it and @shivashirsath/assistant share Forma's React & Morphkit.
  resolve: { dedupe: ['react', 'react-dom', '@shivashirsath/morphkit', '@shivashirsath/morphkit/react'] },
  build: {
    target: 'es2022',
    // morphkit relies on native light-dark(), @layer and @property: keep them unpolyfilled.
    cssTarget: ['chrome123', 'edge123', 'firefox120', 'safari17.5'],
    chunkSizeWarningLimit: 4000,
  },
  optimizeDeps: { exclude: ['@dimforge/rapier3d-compat'] },
}))
