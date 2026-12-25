// Runs the published form of the filter through the real Slub extension on the live page, in a disposable headless
// Chrome for Testing: bun test/aa-frontier.slub.mjs [screenshot.png]
import {resolve} from 'node:path'
import {mkdtemp, rm, mkdir} from 'node:fs/promises'
import {sourceScripts} from '../script-source.js'
import {publicPayload} from '../publish-public.js'
const repo = process.env.SLUB_EXTENSION_DIR || resolve(import.meta.dir, '../../slub-extension')
const {launchTestChrome, sleep, until} = await import(resolve(repo, 'test/cft-helper.js'))
const {createHandler, memoryStore} = await import(resolve(repo, 'server/index.js'))
const store = memoryStore(); await store.publish(publicPayload(await sourceScripts({publicOnly: true})))
const api = createHandler({store, token: 'test-only'})
const server = Bun.serve({hostname: '127.0.0.1', port: 0, fetch: r => api(r)})
await mkdir(resolve(import.meta.dir, '../tmp'), {recursive: true})
const profile = await mkdtemp(resolve(import.meta.dir, '../tmp/aa-slub-'))
const browser = await launchTestChrome({repo, extension: resolve(repo, 'extension'), profile})
let failed = 0
const check = (n, ok, x = '') => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', n, x) }
try {
  const target = await browser.waitForTarget(t => t.type() === 'service_worker' && t.url().endsWith('/background.js'))
  const worker = await target.worker(), id = new URL(target.url()).host
  const ext = await browser.newPage(); await ext.goto(`chrome://extensions/?id=${id}`); await ext.waitForSelector('extensions-manager'); await sleep(500)
  await ext.evaluate(() => document.querySelector('extensions-manager').shadowRoot.querySelector('extensions-detail-view').shadowRoot.querySelector('#allow-user-scripts').shadowRoot.querySelector('cr-toggle').click())
  await until(() => worker.evaluate(async () => { try { await chrome.userScripts.getScripts(); return true } catch { return false } }), 'user scripts permission')
  const panel = await browser.newPage(); await panel.goto(`chrome-extension://${id}/sidepanel.html`)
  const send = m => panel.evaluate(m => chrome.runtime.sendMessage(m), m)
  console.log('sync', JSON.stringify(await send({type: 'settings', apiUrl: `http://127.0.0.1:${server.port}/api/scripts`, devMode: false})))
  const ids = () => worker.evaluate(async () => (await chrome.userScripts.getScripts()).map(s => s.id))
  await until(async () => (await ids()).includes('aa-frontier'), 'filter registered')
  const page = await browser.newPage(); await page.setViewport({width: 1500, height: 950})
  const errors = []; page.on('pageerror', e => errors.push(e.message))
  const visit = () => page.goto('https://artificialanalysis.ai/agents/coding-agents', {waitUntil: 'domcontentloaded', timeout: 60000})
  await visit()
  await page.waitForFunction(() => document.documentElement.dataset.aaFrontier === 'on', {timeout: 30000}).catch(() => {})
  await sleep(1000)
  const look = () => page.evaluate(() => ({state: document.documentElement.dataset.aaFrontier, count: document.querySelector('#aa-frontier')?.shadowRoot.querySelector('.count').textContent, picker: [...document.querySelectorAll('button')].map(b => b.textContent.trim()).find(t => /^\d+ of \d+ models/.test(t))}))
  const on = await look()
  check('filter runs through Slub', on.state === 'on' && /^(\d+) of \1 models/.test(on.picker || ''), JSON.stringify(on))
  if (process.argv[2]) await page.screenshot({path: process.argv[2]})
  await send({type: 'toggle', id: 'aa-frontier', enabled: false})
  check('switch unregisters only this script', !(await ids()).includes('aa-frontier') && (await ids()).length === 6)
  await visit(); await sleep(5000)
  check('switched off: page is untouched', !(await look()).state, JSON.stringify(await look()))
  await send({type: 'toggle', id: 'aa-frontier', enabled: true}); await visit()
  await page.waitForFunction(() => document.documentElement.dataset.aaFrontier === 'on', {timeout: 30000}).catch(() => {})
  check('switched on again', (await look()).state === 'on')
  console.log('page errors:', errors.slice(0, 3).map(e => e.slice(0, 200)))
} catch (e) { failed++; console.log('FAIL', e.message) }
finally { await Promise.race([browser.close(), sleep(3000)]); browser.process()?.kill('SIGKILL'); server.stop(true); await sleep(300); await rm(profile, {recursive: true, force: true}) }
process.exit(failed ? 1 : 0)
