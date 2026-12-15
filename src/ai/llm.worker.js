// Hosts the WebLLM engine off the main thread so the editor stays smooth while the model loads and writes.
import { WebWorkerMLCEngineHandler } from '@mlc-ai/web-llm'

const handler = new WebWorkerMLCEngineHandler()
self.onmessage = (msg) => handler.onmessage(msg)
