// Smoke-test the main workflows in headless Brave and save screenshots to shots/.
import puppeteer from 'puppeteer-core'
import { mkdirSync, readFileSync } from 'node:fs'

const base = process.argv[2] ?? 'http://localhost:5192'
const only = process.argv[3]
mkdirSync('shots', { recursive: true })
const browser = await puppeteer.launch({
  executablePath: process.env.BROWSER ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  headless: 'new',
  protocolTimeout: 0, // the AI test waits minutes for a model download
  userDataDir: process.env.PROFILE, // keep the AI model's download between runs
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
  // AI generation pipeline without the AI: hand-written kit code, the sandbox's guards, then a screenshot.
  async genkit() {
    const page = await open('sample=blank')
    const kite = readFileSync(new URL('./fixtures/kite.kit.js', import.meta.url), 'utf8')
    const made = await page.evaluate(async (code) => {
      const built = await formaAI.buildFromCode(code, { prompt: 'kite fixture' })
      const obj = await formaAI.placeModel(forma, built)
      return { name: obj.name, meshes: built.meshes, moving: built.moving, sky: built.sky, view: forma.view.env, scripts: (() => { let n = 0; obj.traverse((o) => o.userData.script && n++); return n })() }
    }, kite)
    console.log('  built', made)
    await sleep(1500)
    await page.screenshot({ path: 'shots/gen-kit.png' })
    const guards = await page.evaluate(async () => {
      const t = (code) => formaAI.buildFromCode(code).then(() => 'ran', (e) => e.message)
      return {
        loop: await t('while (true) {}'),
        fetch: await t('fetch("https://example.com"); box()'),
        dom: await t('document.body.innerHTML = ""; box()'),
        syntax: await t('box(1, 1, 1'),
        empty: await t('const a = 1'),
        tooMany: await t('for (let i = 0; i < 700; i++) box()'),
      }
    })
    console.log('  guards', guards)
    await page.evaluate(() => forma.setMode('play'))
    await sleep(2500)
    await page.screenshot({ path: 'shots/gen-kit-play.png' })
    await page.evaluate(() => forma.setMode('model'))
    await page.close()
  },

  async genui() {
    const page = await open('sample=blank')
    const btn = await page.waitForSelector('xpath/.//button[contains(., "Generate")]')
    await btn.click()
    await sleep(2500)
    const chip = await page.waitForSelector('.gen__ideas .mk-chip')
    await chip.click()
    await sleep(500)
    await page.screenshot({ path: 'shots/gen-dialog.png' })
    await page.close()
  },

  // Generation through the real dialog and /api/generate (Gemini, or a mock via GEMINI_API_BASE).
  async genai() {
    const page = await open('sample=blank')
    page.setDefaultTimeout(0)
    const prompt = process.env.PROMPT ?? 'a kite with a long string tied to a firki, flying in the sky'
    const t0 = Date.now()
    await (await page.waitForSelector('xpath/.//button[contains(., "Generate")]')).click()
    await page.waitForFunction(() => /free generations left|unreachable/.test(document.querySelector('.gen__credits')?.textContent ?? ''))
    console.log('  credits before:', await page.$eval('.gen__credits', (e) => e.textContent))
    await page.type('.gen-dialog textarea', prompt)
    await (await page.waitForSelector('.gen-dialog .mk-btn--primary, .gen-dialog button.mk-btn[class*=primary]').catch(() => null))
    await page.evaluate(() => [...document.querySelectorAll('.gen-dialog button')].find((b) => b.textContent.trim() === 'Generate').click())
    await page.waitForFunction(() => document.querySelector('.gen__note'), { timeout: 180000 })
    const note = await page.$eval('.gen__note', (e) => e.className + ' | ' + e.textContent)
    console.log('  note:', note, `${((Date.now() - t0) / 1000).toFixed(1)} s`)
    console.log('  credits after:', await page.$eval('.gen__credits', (e) => e.textContent))
    await page.screenshot({ path: 'shots/gen-ai-dialog.png' })
    const code = await page.evaluate(() => forma.selected?.userData.generated?.code ?? '')
    if (process.env.SHOW_CODE) console.log(code)
    await page.evaluate(() => [...document.querySelectorAll('.gen-dialog button')].find((b) => b.textContent.trim() === 'Close').click())
    await sleep(1500)
    await page.screenshot({ path: 'shots/gen-ai.png' })
    await page.close()
  },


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
  // Physics check: glancing hits on the barrier, and a side hit on a rival.
  async crash() {
    const page = await open('sample=racing')
    await page.evaluate(() => forma.setMode('play'))
    await page.waitForFunction(() => forma.player.state?.race?.phase === 'grid' && forma.player.bodies.size > 4, { timeout: 30000 })
    // Side hit on the grid: drive into the parked Rival Silver sideways at 18 km/h.
    const side = await page.evaluate(async () => {
      const P = forma.player, me = forma.scene.getObjectByName('Player Car'), b = P.bodies.get(me)
      const rival = forma.scene.getObjectByName('Rival Silver'), rb = P.bodies.get(rival), tr = P.state.track
      const rl = tr.locate(rival.position)
      const toward = rl.lateral > 0 ? 1 : -1 // we come from the centre side
      const pose = tr.pose(rl.s, rl.lateral - toward * 2.05) // 0.2 m of air between the two cars
      const n = { x: pose.tangent.z, z: -pose.tangent.x } // +lateral
      const rideY = b.translation().y
      b.setTranslation({ x: pose.position.x, y: rideY, z: pose.position.z }, true)
      b.setRotation({ x: 0, y: Math.sin(pose.yaw / 2), z: 0, w: Math.cos(pose.yaw / 2) }, true)
      b.setLinvel({ x: n.x * 8 * toward, y: 0, z: n.z * 8 * toward }, true) // 29 km/h sideways
      b.setAngvel({ x: 0, y: 0, z: 0 }, true)
      const r0 = rb.translation()
      let maxY = 0
      for (let t = 0; t < 1200; t += 40) {
        await new Promise((res) => setTimeout(res, 40))
        maxY = Math.max(maxY, b.translation().y - rideY)
      }
      const r1 = rb.translation(), m1 = b.translation(), mv = b.linvel()
      return {
        rivalBodyType: rb.bodyType(), // 0 dynamic, 1 fixed, 2/3 kinematic
        rivalPushed: Math.hypot(r1.x - r0.x, r1.z - r0.z).toFixed(2) + ' m',
        myMaxLift: maxY.toFixed(2) + ' m',
        mySpeedAfter: (Math.hypot(mv.x, mv.z) * 3.6).toFixed(1) + ' km/h',
      }
    })
    console.log('  side hit on rival', JSON.stringify(side))
    await page.waitForFunction(() => forma.player.state.race.phase === 'racing', { timeout: 30000 })

    // Wall hits at 100 km/h on the back straight, far from the rivals.
    const wall = async (deg) => page.evaluate(async (deg) => {
      const P = forma.player, car = forma.scene.getObjectByName('Player Car'), b = P.bodies.get(car), tr = P.state.track
      // a stretch that is straight for its whole length, well ahead of the rivals (who are just off the grid)
      let best = 0, bestS = 0
      for (let s = tr.length * 0.2; s < tr.length * 0.55; s += 5) {
        let min = Infinity
        for (let d = -20; d <= 70; d += 5) min = Math.min(min, tr.cornerSpeed[tr.pose(s + d).index])
        if (min > best) { best = min; bestS = s }
      }
      const pose = tr.pose(bestS, 0), t = pose.tangent, n = { x: t.z, z: -t.x } // n: +lateral
      const a = (deg * Math.PI) / 180, v = 27.8
      const rideY = 0.01
      const dir = { x: t.x * Math.cos(a) + n.x * Math.sin(a), z: t.z * Math.cos(a) + n.z * Math.sin(a) }
      const yaw = Math.atan2(dir.x, dir.z)
      b.setTranslation({ x: pose.position.x, y: rideY + 0.05, z: pose.position.z }, true)
      b.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true)
      b.setLinvel({ x: dir.x * v, y: 0, z: dir.z * v }, true)
      b.setAngvel({ x: 0, y: 0, z: 0 }, true)
      P.keys.add('KeyW')
      const log = []
      let hint = pose.index
      for (let ms = 0; ms < 2400; ms += 40) {
        await new Promise((r) => setTimeout(r, 40))
        const p = b.translation(), lv = b.linvel(), q = b.rotation()
        const L = tr.locate(p, hint); hint = L.i
        const tt = L.tangent, nn = { x: tt.z, z: -tt.x }
        const h = 2 * Math.atan2(q.y, q.w), th = Math.atan2(tt.x, tt.z)
        log.push({ lat: L.lateral, y: p.y, along: lv.x * tt.x + lv.z * tt.z, normal: lv.x * nn.x + lv.z * nn.z,
          heading: Math.round((Math.atan2(Math.sin(h - th), Math.cos(h - th)) * 180) / Math.PI) })
      }
      P.keys.delete('KeyW')
      // contact = the car's centre within a car's half-width of either wall (inner faces at ±11.5 m)
      const hit = log.findIndex((s) => Math.abs(s.lat) > 9.6)
      if (hit < 1) return { deg, hit: false, maxLat: Math.max(...log.map((s) => Math.abs(s.lat))).toFixed(1) }
      const side = Math.sign(log[hit].lat) // which wall
      const into = (s) => s.normal * side // + = moving into that wall
      const before = log[hit - 1], after = log.slice(hit, hit + 15)
      return {
        deg,
        impactAngle: Math.round((Math.atan2(into(before), Math.abs(before.along)) * 180) / Math.PI) + '°',
        speedBefore: Math.round(Math.hypot(before.along, before.normal) * 3.6),
        alongAfter: Math.round(Math.abs(after.at(-1).along) * 3.6),
        bounceOffWall: Math.max(0, Math.round(-Math.min(...after.map(into)) * 3.6)) + ' km/h',
        noseIntoWallAfter: after.at(-1).heading * side + '°',
        maxLift: Math.max(0, Math.max(...after.map((s) => s.y)) - 0.06).toFixed(2) + ' m',
      }
    }, deg)
    for (const d of [15, 25, 45]) console.log('  wall', JSON.stringify(await wall(d)))
    await page.close()
  },
  // The three AI cars race on their own (you stay on the grid): laps, speed, offs.
  async airace() {
    const page = await open('sample=racing')
    await page.evaluate(() => forma.setMode('play'))
    await page.waitForFunction(() => forma.player.state?.race?.phase === 'racing', { timeout: 30000 })
    // sample every 250 ms in the page: the widest line each car took since the last report
    await page.evaluate(() => {
      window.__wide = {}
      setInterval(() => {
        const tr = forma.player.state.track
        for (const n of ['Rival Blue', 'Rival Yellow', 'Rival Silver']) {
          const L = tr.locate(forma.scene.getObjectByName(n).position), l = Math.abs(L.lateral)
          window.__wide[n] = Math.max(window.__wide[n] ?? 0, l)
          const x = forma.player.state.race.racers[n]
          if (l > 7 && !(window.__wideLog ??= []).some((e) => e.n === n && Math.abs(e.t - forma.player.state.race.time) < 3))
            window.__wideLog.push({ n: n.split(' ')[1], t: +forma.player.state.race.time.toFixed(1), s: Math.round(L.s), lat: +L.lateral.toFixed(1), kmh: Math.round(x.speed * 3.6), corner: Math.round(tr.cornerSpeed[L.i] * 3.6),
              near: Object.values(forma.player.state.race.racers).filter((o) => o.name !== n && Math.abs(o.progress - x.progress) < 12).map((o) => o.name.split(' ').pop() + '@' + Math.round(o.progress - x.progress) + 'm/' + o.lateral.toFixed(1)).join(',') })
        }
      }, 250)
    })
    const t0 = Date.now()
    while (Date.now() - t0 < +(process.env.SECS ?? 120) * 1000) {
      await sleep(+(process.env.EVERY ?? 10000))
      console.log('  ' + await page.evaluate(() => {
        const r = forma.player.state.race
        return `t=${r.time.toFixed(0)}s ` + ['Rival Blue', 'Rival Yellow', 'Rival Silver'].map((n) => {
          const x = r.racers[n]
          const w = (window.__wide[n] ?? 0).toFixed(1)
          window.__wide[n] = 0
          return `${n.split(' ')[1]}: lap ${x.maxLap + 1} widest ${w}m resets ${x.resets} laps[${x.lapTimes.map((t) => t.toFixed(1))}]`
        }).join(' | ')
      }))
      if (await page.evaluate(() => ['Rival Blue', 'Rival Yellow', 'Rival Silver'].every((n) => forma.player.state.race.racers[n].finished))) break
    }
    console.log('  wide moments:', await page.evaluate(() => JSON.stringify(window.__wideLog ?? [])))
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
