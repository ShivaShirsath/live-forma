// Runs AI-written modelling code away from the page: no DOM, no network, no storage, and the main
// thread kills the worker if it runs too long. The code only sees the kit (kit.js) and Math.
import { createKit, KIT_NAMES } from './kit.js'

const send = self.postMessage.bind(self)
const BLOCKED = [
  'fetch', 'XMLHttpRequest', 'WebSocket', 'WebTransport', 'EventSource', 'importScripts', 'indexedDB', 'caches',
  'BroadcastChannel', 'Worker', 'SharedWorker', 'navigator', 'location', 'postMessage', 'close', 'setTimeout', 'setInterval',
]
for (const name of BLOCKED) {
  try {
    Object.defineProperty(self, name, { value: undefined, writable: false, configurable: false })
  } catch {
    // Some engines expose a few of these as non-configurable: nothing to hide then.
  }
}

/** Line in the generated code from an error stack (new Function adds two header lines, "use strict" one more). */
function lineOf(err) {
  const m = /<anonymous>:(\d+):\d+/.exec(err?.stack ?? '')
  return m ? Math.max(1, +m[1] - 3) : null
}

self.onmessage = ({ data }) => {
  const kit = createKit()
  try {
    const run = new Function(...KIT_NAMES, `"use strict";\n${data.code}`)
    run(...KIT_NAMES.map((k) => kit.api[k]))
    const result = kit.result()
    if (!result.count) throw new Error('The code ran but made no parts: call box(), sphere(), group() and so on')
    send({ ok: true, result })
  } catch (err) {
    send({ ok: false, error: String(err?.message ?? err), line: lineOf(err) })
  }
}
