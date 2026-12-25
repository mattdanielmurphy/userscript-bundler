// Loads every script through the real Slub extension in a disposable headless Chrome for Testing and opens the sites
// they run on, signed out: bun test/all-scripts.slub.mjs [url…]. Reports script errors and what each page shows.
import {resolve} from 'node:path'
import {mkdtemp, rm, mkdir} from 'node:fs/promises'
import {sourceHandler} from '../script-source.js'
const repo = process.env.SLUB_EXTENSION_DIR || resolve(import.meta.dir, '../../slub-extension')
const {launchTestChrome, sleep, until} = await import(resolve(repo, 'test/cft-helper.js'))
const handler = sourceHandler(), server = Bun.serve({hostname: '127.0.0.1', port: 0, fetch: r => new URL(r.url).pathname === '/none' ? Response.json([]) : handler(r)})
await mkdir(resolve(import.meta.dir, '../tmp'), {recursive: true})
const profile = await mkdtemp(resolve(import.meta.dir, '../tmp/all-slub-'))
const browser = await launchTestChrome({repo, extension: resolve(repo, 'extension'), profile})
const SITES = process.argv.slice(2).length ? process.argv.slice(2) : ['https://www.youtube.com/watch?v=jNQXAC9IVRw', 'https://gemini.google.com/app', 'https://www.perplexity.ai/', 'https://www.forbes.com/',
  'https://rateyourmusic.com/', 'https://torrentmac.net/', 'https://1337x.to/', 'https://embed.music.apple.com/ca/album/kind-of-blue/268443092', 'https://xkcd.com/353/', 'https://www.nytimes.com/',
  'https://artificialanalysis.ai/', 'https://app.asana.com/', 'https://contentconnections.ca/Practice/', 'https://www.onlinelearningbc.com/d2l/login', 'https://www.studyforge.net/', 'https://en.wikipedia.org/wiki/Edmonton']
let failed = 0
try {
  const target = await browser.waitForTarget(t => t.type() === 'service_worker' && t.url().endsWith('/background.js'))
  const worker = await target.worker(), id = new URL(target.url()).host
  const ext = await browser.newPage(); await ext.goto(`chrome://extensions/?id=${id}`); await ext.waitForSelector('extensions-manager'); await sleep(500)
  await ext.evaluate(() => document.querySelector('extensions-manager').shadowRoot.querySelector('extensions-detail-view').shadowRoot.querySelector('#allow-user-scripts').shadowRoot.querySelector('cr-toggle').click())
  await until(() => worker.evaluate(async () => { try { await chrome.userScripts.getScripts(); return true } catch { return false } }), 'user scripts permission')
  await worker.evaluate(devUrl => chrome.storage.local.set({devUrl}), `http://127.0.0.1:${server.port}/api/userscripts/source`)
  const panel = await browser.newPage(); await panel.goto(`chrome-extension://${id}/sidepanel.html`)
  const send = m => panel.evaluate(m => chrome.runtime.sendMessage(m), m)
  console.log('sync', JSON.stringify(await send({type: 'settings', apiUrl: `http://127.0.0.1:${server.port}/none`, devMode: false, localScripts: true})))
  const s = await send({type: 'status'}), on = await worker.evaluate(async () => (await chrome.userScripts.getScripts()).map(x => x.id))
  console.log(s.scripts.length, 'scripts;', on.length, 'registrations; off:', s.scripts.filter(x => !on.includes(x.id)).map(x => x.id).join(', '))
  if (s.scripts.length < 20 || s.localError) failed++
  // The switches as the owner sees them: one per script, matching what runs, and a click really turns one off and on.
  await panel.setViewport({width: 420, height: 1000}); await panel.reload(); await sleep(800)
  await panel.evaluate(() => document.querySelector('#offline-settings').click())
  const boxes = () => panel.evaluate(() => [...document.querySelectorAll('#scripts input[type=checkbox]')].map(b => b.checked))
  await until(async () => (await boxes()).length === s.scripts.length, 'the switch list')
  const before = await boxes(), first = before.indexOf(true)
  const click = () => panel.evaluate(i => document.querySelectorAll('#scripts input[type=checkbox]')[i].click(), first)
  await (await panel.$('#scripts')).screenshot({path: resolve(import.meta.dir, '../tmp/script-switches.png')})
  await click(); await until(async () => (await worker.evaluate(async () => (await chrome.userScripts.getScripts()).length)) < on.length, 'switching off')
  // The switch locks while it saves, then the list is redrawn.
  await until(async () => (await boxes())[first] === false && await panel.evaluate(i => !document.querySelectorAll('#scripts input[type=checkbox]')[i].disabled, first), 'the switch to finish saving'); await sleep(500)
  await click(); await until(async () => (await worker.evaluate(async () => (await chrome.userScripts.getScripts()).length)) === on.length, 'switching on')
  console.log('switches:', before.length, 'shown,', before.filter(Boolean).length, 'on; off and on again works')
  for (const url of SITES) {
    const page = await browser.newPage(); await page.setViewport({width: 1400, height: 900})
    const errors = [], logs = []
    page.on('console', async m => { const t = m.text(); if (/\[Slub\]|TrustedHTML|\[Compat\]/.test(t)) errors.push((t + ' ' + (await Promise.all(m.args().map(a => a.evaluate(x => x?.stack || '').catch(() => '')))).join(' ')).slice(0, 400)); else if (m.type() !== 'error' && m.type() !== 'warn') logs.push(t.slice(0, 90)) })
    page.on('pageerror', e => { if (/userscript|chrome-extension|--page|TrustedHTML/i.test(e.stack || e.message)) errors.push('page: ' + (e.stack || e.message).slice(0, 400)) })
    let nav = ''
    try { const r = await page.goto(url, {waitUntil: 'domcontentloaded', timeout: 30000}); nav = r?.status() } catch (e) { nav = e.message.slice(0, 90) }
    await sleep(6000)
    const seen = await page.evaluate(() => ({title: document.title.slice(0, 60), gmLeak: typeof window.GM_xmlhttpRequest})).catch(e => ({err: e.message.slice(0, 80)}))
    // Does the script do its job here, not just load?
    const tabId = await worker.evaluate(async u => (await chrome.tabs.query({})).find(t => t.url === u)?.id, page.url())
    const menu = tabId ? (await send({type: 'menus', tabId})).map(c => c.name) : []
    const works = {
      'www.youtube.com': async () => {
        const c = (await send({type: 'menus', tabId})).find(c => /filler/i.test(c.name))
        if (c) { await send({type: 'runMenu', portId: c.portId, id: c.id}); await sleep(1500) }
        const saved = (await worker.evaluate(() => chrome.storage.local.get('gm:youtube-master')))['gm:youtube-master'] || {}
        return {menu: menu.length, player: await page.evaluate(() => typeof document.querySelector('#movie_player')?.getPlayerResponse), saved: Object.keys(saved)}
      },
      'gemini.google.com': () => page.evaluate(() => ({readsPageRequests: /batchexecute/.test(window.fetch.toString())})),
      'artificialanalysis.ai': () => page.waitForSelector('#aa3d-card', {timeout: 15000}).then(() => ({chart3d: true}), () => ({chart3d: false})),
      'embed.music.apple.com': () => page.evaluate(() => ({taller: document.querySelector('embed-root')?.shadowRoot?.querySelector('.container-player')?.style.height})),
      'xkcd.com': () => page.evaluate(() => ({explainFrame: !!document.querySelector('iframe[src*=explainxkcd]')})),
    }[new URL(url).hostname]
    if (works) console.log('      works:', JSON.stringify(await works().catch(e => e.message)))
    if (menu.length) console.log('      menu:', menu.slice(0, 6).join(' | '))
    if (errors.length || seen.gmLeak === 'function') failed++
    console.log(errors.length ? 'FAIL' : 'ok  ', nav, url, JSON.stringify(seen), '\n      log:', [...new Set(logs)].slice(0, 4).join(' | '), errors.length ? '\n      ' + [...new Set(errors)].slice(0, 4).join('\n      ') : '')
    await page.close()
  }
} catch (e) { failed++; console.log('FAIL', e.message) }
finally { await Promise.race([browser.close(), sleep(3000)]); browser.process()?.kill('SIGKILL'); server.stop(true); await sleep(300); await rm(profile, {recursive: true, force: true}) }
process.exit(failed ? 1 : 0)
