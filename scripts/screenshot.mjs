// Headless capture: node scripts/screenshot.mjs <url> <out.png> [waitMs] [evalJs]
import puppeteer from 'puppeteer-core'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

const [url = 'http://localhost:5173/', out = 'shots/forma.png', wait = '1500', script] = process.argv.slice(2)
const browser = await puppeteer.launch({
  executablePath: process.env.BROWSER ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  headless: 'new',
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPU', '--use-angle=metal', '--ignore-gpu-blocklist'],
})
const page = await browser.newPage()
page.on('console', (m) => ['error', 'warn'].includes(m.type()) && console.log(`[${m.type()}]`, m.text().slice(0, 300)))
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
await page.setViewport({ width: 1600, height: 960, deviceScaleFactor: 2 })
await page.goto(url, { waitUntil: 'networkidle0' })
await page.waitForFunction('window.__formaReady === true', { timeout: 90000 }).catch(() => console.log('not ready'))
if (script) console.log('eval →', await page.evaluate(script))
await new Promise((r) => setTimeout(r, +wait))
console.log('gpu:', await page.evaluate(() => !!navigator.gpu), 'backend:', await page.evaluate(() => window.forma?.backend))
mkdirSync(dirname(out), { recursive: true })
await page.screenshot({ path: out })
await browser.close()
console.log('saved', out)
