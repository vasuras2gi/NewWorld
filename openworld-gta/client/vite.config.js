import react from '@vitejs/plugin-react'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// "Game me daalo" in the Mission Maker: only on this computer's own dev server, only this one file
const gamePack = () => ({
  name: 'game-pack',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__gamepack', (req, res) => {
      const end = (code) => { res.statusCode = code; res.end() }
      const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress), from = req.headers.origin
      if (req.method !== 'POST' || !local || !(req.headers['content-type'] || '').startsWith('application/json') || !from || new URL(from).host !== req.headers.host) return end(403)
      const parts = []
      let size = 0
      req.on('data', (d) => { size += d.length; if (size > 60e6) { end(413); req.destroy() } else parts.push(d) })
      req.on('end', async () => {
        try {
          const p = JSON.parse(Buffer.concat(parts).toString('utf8'))
          if (!Array.isArray(p.missions) || !Array.isArray(p.clips) || !Array.isArray(p.combos)) return end(400)
          await writeFile(fileURLToPath(new URL('./public/gamepack.json', import.meta.url)), JSON.stringify({ v: 1, missions: p.missions, clips: p.clips, combos: p.combos }))
          end(204)
        } catch { end(400) }
      })
    })
  },
})

// https://vite.dev/config/
export default defineConfig({
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  plugins: [react(), gamePack()],
  server: { watch: { ignored: ['**/public/gamepack.json'] } },
})
