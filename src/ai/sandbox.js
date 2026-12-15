// Main-thread side of the sandbox: one short-lived worker per run, killed after a time limit.

export function runSandbox(code, { timeout = 4000 } = {}) {
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./sandbox.worker.js', import.meta.url), { type: 'module' })
    const timer = setTimeout(() => {
      worker.terminate()
      resolve({ ok: false, error: `The code took longer than ${timeout / 1000} s (an endless loop?)` })
    }, timeout)
    worker.onmessage = ({ data }) => {
      clearTimeout(timer)
      worker.terminate()
      resolve(data)
    }
    worker.onerror = (e) => {
      e.preventDefault()
      clearTimeout(timer)
      worker.terminate()
      resolve({ ok: false, error: e.message || 'The code could not run' })
    }
    worker.postMessage({ code })
  })
}
