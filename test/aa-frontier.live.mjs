// Checks the coding frontier filter on the real page in a headless Chrome: node test/aa-frontier.live.mjs [screenshot.png]
// Run it when the page's own notice says it isn't filtering. Never opens a window.
import fs from "node:fs"
import puppeteer from "puppeteer-core"

const URL = "https://artificialanalysis.ai/agents/coding-agents"
const dir = new globalThis.URL("../userscripts/aa-frontier/", import.meta.url)
const src = fs.readFileSync(new globalThis.URL("00-core.js", dir), "utf8") + fs.readFileSync(new globalThis.URL("01-frontier.js", dir), "utf8")
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = 0
const check = (name, ok, extra = "") => { if (!ok) failed++; console.log(ok ? "ok  " : "FAIL", name, extra) }

const browser = await puppeteer.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true })
try {
	const page = await browser.newPage()
	const errors = []
	page.on("pageerror", (e) => errors.push(e.message))
	await page.setViewport({ width: 1500, height: 950 })
	const settled = (want) => page.waitForFunction((w) => document.documentElement.dataset.aaFrontier === w, { timeout: 30000 }, want).then(() => sleep(800))
	const look = () => page.evaluate(() => {
		const r = document.querySelector("#aa-frontier")?.shadowRoot
		return { count: r?.querySelector(".count").textContent, picker: [...document.querySelectorAll("button")].map((b) => b.textContent.trim()).find((t) => /^\d+ of \d+ models/.test(t)) }
	})
	const press = (q) => page.evaluate((q) => document.querySelector("#aa-frontier").shadowRoot.querySelector(q).click(), q)

	await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 60000 })
	await page.evaluate(src)
	await settled("on")
	const on = await look()
	check("filters on load", /^(\d+) of \1 models/.test(on.picker), JSON.stringify(on))
	if (process.argv[2]) { await press(".jump"); await sleep(2500); await page.screenshot({ path: process.argv[2] }) }
	await press(".sw"); await settled("off")
	const off = await look()
	check("switch shows AA's own view", off.picker !== on.picker && !/^(\d+) of \1 /.test(off.picker), JSON.stringify(off))
	await press(".sw"); await settled("on")
	check("switch filters again", (await look()).picker === on.picker)

	// AA's own router switch rebuilds the list; the filter has to come back by itself
	const routers = () => page.evaluate(() => [...document.querySelectorAll('button[role="switch"]')].find((b) => /router/i.test(b.parentElement.textContent))?.click())
	await routers(); await sleep(4000)
	check("survives the page rebuilding its list", (await look()).picker === on.picker, JSON.stringify(await look()))
	await routers(); await sleep(4000)

	await page.reload({ waitUntil: "domcontentloaded" })
	await page.evaluate(src); await settled("on")
	await press(".sw"); await settled("off")
	check("off still means AA's view after a reload", (await look()).picker === off.picker, JSON.stringify(await look()))

	// data gone: rename the score field in what the page receives
	await page.setRequestInterception(true)
	page.on("request", async (r) => {
		if (r.resourceType() !== "document" || r.method() !== "GET") return r.continue()
		const html = await (await fetch(r.url(), { headers: { "User-Agent": "Mozilla/5.0" } })).text()
		r.respond({ status: 200, contentType: "text/html; charset=utf-8", body: html.replaceAll('\\"costUsd\\"', '\\"movedCost\\"') })
	})
	await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 60000 })
	await page.evaluate(src); await settled("error")
	const bad = await look()
	check("says so when the data has moved", /^Not filtering: /.test(bad.count), bad.count)
	check("no page errors before that", !errors.filter((e) => /frontier/i.test(e)).length, errors.slice(0, 2).join(" | ").slice(0, 300))
} catch (e) { failed++; console.log("FAIL", e.message) }
await Promise.race([browser.close(), sleep(3000)])
browser.process()?.kill("SIGKILL")
process.exit(failed ? 1 : 0)
