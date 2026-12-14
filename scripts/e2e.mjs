// Smoke-test the main workflows in headless Brave and save screenshots to shots/.
import puppeteer from 'puppeteer-core'
import { mkdirSync } from 'node:fs'

const base = process.argv[2] ?? 'http://localhost:5192'
const only = process.argv[3]
mkdirSync('shots', { recursive: true })
const browser = await puppeteer.launch({
  executablePath: process.env.BROWSER ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  headless: 'new',
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--ignore-gpu-blocklist'],
})
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function open(query) {
  const page = await browser.newPage()
  page.on('console', (m) => ['error', 'warn'].includes(m.type()) && !m.text().includes('Clock') && console.log(`  [${m.type()}]`, m.text().slice(0, 240)))
  page.on('pageerror', (e) => console.log('  [pageerror]', e.message))
  await page.setViewport({ width: 1600, height: 960, deviceScaleFactor: 2 })
  await page.goto(`${base}/?fresh&${query}`, { waitUntil: 'networkidle0' })
  await page.waitForFunction('window.__formaReady === true', { timeout: 90000 })
  return page
}
async function viewportBox(page) {
  return page.evaluate(() => { const r = document.querySelector('.viewport-canvas').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } })
}

const FIX = process.env.FIXTURES
const tests = {
  async race3laps() {
    const page = await open('sample=racing')
    await page.evaluate(() => forma.setMode('play'))
    await page.waitForFunction(() => forma.player.state?.race?.phase === 'racing', { timeout: 30000 })
    // Autopilot: presses the same keys a player would, steering at a point ahead and braking for corners.
    await page.evaluate(() => {
      const P = forma.player
      const car = forma.scene.getObjectByName('Player Car')
      window.__auto = setInterval(() => {
        const tr = P.state.track, keys = P.keys
        if (!tr || !P.running) return
        const loc = tr.locate(car.position)
        const b = P.bodies.get(car), v = b.linvel(), sp = Math.hypot(v.x, v.z)
        const target = tr.pose(loc.s + 14 + sp * 0.35).position
        const fwd = new car.position.constructor(0, 0, 1).applyQuaternion(car.quaternion)
        const to = target.clone().sub(car.position)
        const cross = fwd.z * to.x - fwd.x * to.z // >0: target is to the left
        const ang = Math.atan2(cross, fwd.x * to.x + fwd.z * to.z)
        ;['KeyA', 'KeyD', 'KeyW', 'KeyS'].forEach((k) => keys.delete(k))
        if (ang > 0.04) keys.add('KeyA'); else if (ang < -0.04) keys.add('KeyD')
        let limit = 99
        for (let d = 0; d < 70; d += 5) limit = Math.min(limit, Math.sqrt(tr.cornerSpeed[tr.pose(loc.s + d).index] ** 2 * 0.62 + 2 * 11 * d))
        if (sp < limit) keys.add('KeyW'); else if (sp > limit + 3) keys.add('KeyS')
      }, 40)
    })
    const t0 = Date.now()
    let last = ''
    while (Date.now() - t0 < 200000) {
      await sleep(+(process.env.EVERY ?? 10000))
      const st = await page.evaluate(() => {
        const r = forma.player.state.race, me = r.racers['You']
        const car = forma.scene.getObjectByName('Player Car')
        const loc = forma.player.state.track.locate(car.position), b = forma.player.bodies.get(car), v = b.linvel()
        return JSON.stringify({ i: loc.i, lat: +loc.lateral.toFixed(1), kmh: Math.round(Math.hypot(v.x, v.z) * 3.6), prog: Math.round(me.progress), keys: [...forma.player.keys].join('+'), x: Math.round(car.position.x), z: Math.round(car.position.z), phase: r.phase, t: +r.time.toFixed(1), lap: me.maxLap + 1, best: me.bestLap && +me.bestLap.toFixed(2), laps: me.lapTimes.map((x) => +x.toFixed(1)),
          y: +car.position.y.toFixed(2), order: r.standings().map((x) => x.name.replace('Rival ', '')).join('>') })
      })
      console.log('  ', st)
      last = st
      if (st.includes('"finished"')) break
    }
    await sleep(1500)
    await page.screenshot({ path: 'shots/race-results.png' })
    await page.close()
  },
  async racing() {
    const page = await open('sample=racing')
    await sleep(1500)
    await page.screenshot({ path: 'shots/race-edit.png' })
    await page.evaluate(() => forma.setMode('play'))
    await sleep(2200)
    await page.screenshot({ path: 'shots/race-lights.png' })
    const probe = () => page.evaluate(() => {
      const r = forma.player.state.race
      const car = forma.scene.getObjectByName('Player Car')
      const b = forma.player.bodies.get(car)
      const v = b?.linvel()
      return JSON.stringify({ phase: r?.phase, t: +r?.time.toFixed(1), status: forma.status.slice(0, 120),
        pos: car.position.toArray().map((x) => +x.toFixed(1)), kmh: v ? Math.round(Math.hypot(v.x, v.z) * 3.6) : null,
        up: +new forma.player.camera.up.constructor(0, 1, 0).applyQuaternion(car.quaternion).y.toFixed(2),
        standings: r?.standings().map((x) => `${x.name}:${Math.round(x.progress)}`).join(' ') })
    })
    await sleep(2400)
    console.log('  at GO :', await probe())
    await page.keyboard.down('KeyW')
    await sleep(3500)
    console.log('  +3.5s :', await probe())
    await page.screenshot({ path: 'shots/race-drive.png' })
    await sleep(3000)
    console.log('  +6.5s :', await probe())
    await page.keyboard.down('KeyA')
    await sleep(900)
    await page.keyboard.up('KeyA')
    console.log('  steer :', await probe())
    await sleep(1500)
    await page.keyboard.up('KeyW')
    await page.screenshot({ path: 'shots/race-drive2.png' })
    console.log('  end   :', await probe())
    await page.close()
  },
  async imports() {
    const page = await open('sample=blank')
    const input = await page.$('input[type=file][multiple]')
    await input.uploadFile(`${FIX}/scan-points.ply`, `${FIX}/scan-splat.ply`, `${FIX}/box.obj`)
    await page.waitForFunction(() => forma.content.length >= 6, { timeout: 30000 }).catch(() => console.log('  imports incomplete'))
    await page.evaluate(() => {
      const [pts, splat, box] = forma.content.slice(-3)
      pts.position.x = -2.6; splat.position.x = 0; box.position.x = 2.6
      box.scale.setScalar(0.5)
      forma.scene.getObjectByName('Cube').visible = false
      forma.select(splat)
      forma.focus(null)
    })
    await sleep(1500)
    console.log('  content:', await page.evaluate(() => forma.content.map((o) => `${o.name}:${o.type}`).join(', ')))
    console.log('  status:', await page.evaluate(() => forma.status))
    await page.screenshot({ path: 'shots/imports.png' })
    // save + reload project roundtrip
    const json = await page.evaluate(async () => (await import('/src/engine/io.js')).serializeProject(forma).length)
    console.log('  project bytes:', json)
    await page.close()
  },
  async theme3d() {
    const page = await open('sample=game')
    await page.evaluate(() => { localStorage.setItem('forma-theme', JSON.stringify({ morph: '3d', scheme: 'light' })); dispatchEvent(new StorageEvent('storage', { key: 'forma-theme' })) })
    await page.reload({ waitUntil: 'networkidle0' })
    await page.waitForFunction('window.__formaReady === true')
    await page.evaluate(() => forma.select(forma.scene.getObjectByName('Player')))
    await sleep(800)
    await page.screenshot({ path: 'shots/theme-3d.png' })
    await page.evaluate(() => localStorage.removeItem('forma-theme'))
    await page.close()
  },
  async sculpt() {
    const page = await open('sample=sculpt')
    await sleep(800)
    const v = await viewportBox(page)
    const cx = v.x + v.w / 2, cy = v.y + v.h / 2
    // A few clay strokes across the ball, mirrored by symmetry.
    for (const [dy, brush] of [[-80, '1'], [-20, '1'], [40, '2'], [90, '3']]) {
      await page.keyboard.press(brush)
      await page.mouse.move(cx + 30, cy + dy)
      await page.mouse.down()
      for (let i = 0; i <= 20; i++) await page.mouse.move(cx + 30 + i * 6, cy + dy - Math.sin(i / 3) * 10, { steps: 2 })
      await page.mouse.up()
    }
    await sleep(500)
    console.log('  undo stack:', await page.evaluate(() => forma.history.undos.map((c) => c.label).join(' | ')))
    await page.screenshot({ path: 'shots/sculpt.png' })
    await page.close()
  },
  async car() {
    const page = await open('sample=car')
    await sleep(1500)
    await page.screenshot({ path: 'shots/car-model.png' })
    await page.evaluate(() => { forma.select(null); return forma.setMode('render') })
    await page.waitForFunction(() => forma.pathRender.samples >= 120 || forma.pathRender.stage === 'complete', { timeout: 240000 }).catch(() => console.log('  timeout waiting for samples'))
    console.log('  render:', await page.evaluate(() => JSON.stringify({ stage: forma.pathRender.stage, spp: forma.pathRender.samples, status: forma.status })))
    await page.screenshot({ path: 'shots/car-render.png' })
    await page.close()
  },
  async game() {
    const page = await open('sample=game')
    await sleep(800)
    await page.screenshot({ path: 'shots/game-edit.png' })
    await page.evaluate(() => forma.setMode('play'))
    await sleep(1000)
    await page.keyboard.down('KeyW')
    await sleep(1600)
    await page.keyboard.up('KeyW')
    await page.keyboard.down('KeyD')
    await sleep(900)
    await page.keyboard.up('KeyD')
    console.log('  play:', await page.evaluate(() => JSON.stringify({ hud: forma.player.hud, status: forma.status, p: forma.scene.getObjectByName('Player').position.toArray().map((x) => +x.toFixed(2)) })))
    await page.screenshot({ path: 'shots/game-play.png' })
    await page.evaluate(() => forma.setMode('model'))
    await sleep(300)
    console.log('  after stop:', await page.evaluate(() => JSON.stringify(forma.scene.getObjectByName('Player').position.toArray())))
    await page.close()
  },
  async code() {
    const page = await open('sample=racing')
    await page.evaluate(() => forma.select(forma.scene.getObjectByName('Player Car')))
    await sleep(400)
    await page.screenshot({ path: 'shots/code-panel.png' })
    const btn = await page.waitForSelector('xpath/.//button[contains(., "Open code")]')
    await btn.click()
    await sleep(600)
    await page.screenshot({ path: 'shots/code-editor.png' })
    await page.close()
  },
  async ui() {
    const page = await open('sample=racing')
    await page.evaluate(() => forma.select(forma.scene.getObjectByName('Rival Blue')))
    await sleep(300)
    await page.click('.props__head input')
    await sleep(200)
    await page.hover('.add-grid--small .add-tile:nth-child(2)')
    await sleep(700)
    await page.screenshot({ path: 'shots/ui-tooltip.png' })
    await page.hover('.tree__row.is-selected button.tree__tag')
    await sleep(700)
    await page.screenshot({ path: 'shots/ui-tree-tip.png', clip: { x: 0, y: 300, width: 800, height: 600 } })
    await page.click('.tree__row.is-selected button.tree__tag')
    await sleep(600)
    console.log('  code dialog open:', await page.evaluate(() => !!document.querySelector('dialog[open]')))
    await page.keyboard.press('Escape')
    await sleep(300)
    await page.click('.play-btn')
    await page.waitForFunction(() => forma.player.state?.race?.phase === 'racing', { timeout: 30000 })
    await page.hover('.play-bar')
    await sleep(700)
    console.log('  playing:', await page.evaluate(() => JSON.stringify({ immersive: document.querySelector('.forma').hasAttribute('data-immersive'), fullscreen: !!document.fullscreenElement, canvas: [innerWidth, document.querySelector('.viewport-canvas').clientWidth] })))
    await page.screenshot({ path: 'shots/ui-play.png' })
    await page.click('.play-bar__stop')
    await sleep(600)
    console.log('  stopped:', await page.evaluate(() => JSON.stringify({ mode: forma.mode, immersive: document.querySelector('.forma').hasAttribute('data-immersive'), fullscreen: !!document.fullscreenElement })))
    await page.close()
  },
  async clay3d() {
    const page = await open('sample=racing')
    console.log('  style:', await page.evaluate(() => document.querySelector('.forma').dataset.morph))
    await page.evaluate(() => forma.select(forma.scene.getObjectByName('Player Car')))
    await sleep(500)
    await page.hover('.add-grid .add-tile:nth-child(3)')
    await sleep(500)
    await page.screenshot({ path: 'shots/clay3d-dark.png' })
    await page.click('button[aria-label="Toggle light or dark"]')
    await sleep(600)
    await page.screenshot({ path: 'shots/clay3d-light.png' })
    await page.click('button[aria-label="Toggle light or dark"]')
    await page.close()
  },
  async materials() {
    const page = await open('sample=materials')
    await page.evaluate(() => forma.setMode('render'))
    await page.waitForFunction(() => forma.pathRender.samples >= 100, { timeout: 240000 }).catch(() => console.log('  timeout'))
    await page.screenshot({ path: 'shots/materials-render.png' })
    await page.close()
  },
}

for (const [name, fn] of Object.entries(tests)) {
  if (only && !only.split(',').includes(name)) continue
  const t = performance.now()
  console.log(`▶ ${name}`)
  try { await fn() } catch (e) { console.log('  FAILED', e.message) }
  console.log(`  ${((performance.now() - t) / 1000).toFixed(1)}s`)
}
await browser.close()
