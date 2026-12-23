// ==UserScript==
// @name         Artificial Analysis Coding Frontier
// @namespace    local.aa.frontier
// @version      1.0.0
// @description  On Artificial Analysis's Coding Agent Index: only OpenAI and Anthropic, every effort level, on or near the score-for-cost frontier, with time per task on each label. One switch shows everything again.
// @match        https://artificialanalysis.ai/*
// @grant        GM_addElement
// @run-at       document-idle
// ==/UserScript==

// AA's own charts all draw from one React context: { rows, allRows, selectedIds, setSelectedIds, includeRouterModels, … }.
// allRows is a filtered copy the page makes from its full row list whenever includeRouterModels changes. So: put our rows in
// that list, flip the flag there and back so the page takes its copy, and put the list back. Other companies are then gone
// from the charts, the Pareto line and the picker, rather than dimmed. AA's row objects are never edited (labels go on copies).
;(function () {
	"use strict"
	const MARK = "aaFrontier" // <html data-aa-frontier="…"> tells this side (and tests) how it went

	function page(core, MARK) {
		const TAG = "[AA frontier]", KEY = "aa-frontier-closeness", WAIT_MS = 15000
		const PAGE = /^(\/[a-z]{2})?\/agents\/coding-agents\/?$/
		const chart = () => document.querySelector('[id*="coding-agent-index-vs-cost"]') || [...document.querySelectorAll("h2, h3")].find((h) => /index vs\.? cost/i.test(h.textContent))
		const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
		const state = { on: true, busy: false, mine: null, before: null, tries: 0, last: 0, since: 0, error: "" }
		let ui = null

		// ---- AA's data ----
		function find() {
			for (const el of document.querySelectorAll("h1, h2, h3")) {
				const key = Object.keys(el).find((k) => k.startsWith("__reactFiber"))
				if (!key) continue
				let root = el[key]
				while (root.return) root = root.return
				for (const stack = [root]; stack.length; ) {
					const f = stack.pop(), v = f.memoizedProps && f.memoizedProps.value
					if (v && typeof v === "object" && Array.isArray(v.allRows) && typeof v.setSelectedIds === "function" && typeof v.setIncludeRouterModels === "function") {
						return { ctx: v, base: fullList(f.return, v) }
					}
					if (f.sibling) stack.push(f.sibling)
					if (f.child) stack.push(f.child)
				}
				return null
			}
			return null
		}
		// The list allRows is filtered from is only held in the memo cache of the component above. Told by what's in it: the
		// longest other list whose rows have everything the context's own rows have.
		function fullList(up, ctx) {
			const keys = Object.keys(ctx.allRows[0] || {})
			let best = null
			for (let i = 0; up && i < 3 && !best; i++, up = up.return) {
				const cache = up.updateQueue && up.updateQueue.memoCache
				for (const a of cache ? cache.data.flat() : [])
					if (Array.isArray(a) && a !== ctx.allRows && a !== ctx.rows && a.length >= ctx.allRows.length && a[0] && a[0].id && keys.every((k) => k in a[0]) && (!best || a.length > best.length)) best = a
			}
			return best
		}
		async function until(test, ms = 3000) {
			for (const end = Date.now() + ms; Date.now() < end; await sleep(30)) { const s = find(); if (s && test(s.ctx)) return s }
			return null
		}
		// make the page take a fresh copy of its row list; `rows` (if given) stands in for the list while it does
		async function recopy(rows) {
			const s = find(), base = s.base, real = base.slice(), flag = s.ctx.includeRouterModels
			if (rows) base.splice(0, base.length, ...rows)
			try {
				s.ctx.setIncludeRouterModels(!flag)
				const mid = await until((c) => c.includeRouterModels === !flag)
				if (!mid) throw new Error("the page didn't refresh its list")
				mid.ctx.setIncludeRouterModels(flag)
				const end = await until((c) => c.includeRouterModels === flag)
				if (!end) throw new Error("the page didn't refresh its list")
				return end.ctx
			} finally { if (rows) base.splice(0, base.length, ...real) }
		}

		const closeness = () => { let v = null; try { v = localStorage.getItem(KEY) } catch {} const n = parseFloat(v); return n >= 0 && n <= 100 ? n : core.DEFAULT_CLOSENESS }
		async function apply() {
			const s = find()
			if (!s) return
			if (!s.base) throw new Error("its list of models has moved")
			const missing = core.usable(s.base).filter((x) => !x[1]).map((x) => x[0])
			if (missing.length) throw new Error(`no score and cost found for ${missing.join(" or ")}`)
			const kept = core.nearFrontier(s.base, closeness()), by = new Map(s.base.map((r) => [r.id, r]))
			// what to go back to: the picks before us, or AA's default ones when the link already carries ours (after a reload)
			if (!state.before) {
				const now = [...s.ctx.selectedIds], ids = new Set(kept.map((e) => e.id))
				state.before = now.length === ids.size && now.every((id) => ids.has(id)) ? s.base.filter((r) => r.isDefault).map((r) => r.id) : now
			}
			const rows = kept.map((e) => {
				const name = core.shortName(e, kept)
				return { ...by.get(e.id), shortLabel: name, label: name, isRouter: false }
			})
			// pick first, shrink second: the page's setter keeps any pick it can't see, and would carry AA's own ones in the link
			s.ctx.setSelectedIds(kept.map((e) => e.id))
			if (!(await until((c) => c.selectedIds.size === kept.length && kept.every((e) => c.selectedIds.has(e.id))))) throw new Error("the page didn't take the picks")
			await recopy(rows)
			const done = await until((c) => c.rows.length === kept.length && c.allRows.length === kept.length)
			if (!done) throw new Error("the page didn't take the shorter list")
			state.mine = done.ctx.allRows
			state.shown = kept.length
			state.total = s.base.length
			console.log(TAG, `showing ${kept.length} of ${s.base.length}`, kept.map((e) => `${e.label} ${e.score.toFixed(1)} $${e.cost.toFixed(2)}`).join(", "))
		}
		async function restore() {
			const ctx = await recopy(null)
			if (state.before) ctx.setSelectedIds(state.before)
			state.mine = null
		}
		async function run(job) {
			if (state.busy) return
			state.busy = true
			draw()
			try { await job(); state.error = "" } catch (e) { state.error = e.message; console.error(TAG, e) }
			state.busy = false
			document.documentElement.dataset[MARK] = state.error ? "error" : state.on ? "on" : "off"
			draw()
		}

		// ---- the switch ----
		const CSS = `
:host{all:initial;position:fixed;left:16px;bottom:16px;z-index:40;font:13px/1.4 ui-sans-serif,system-ui,sans-serif;--bg:#fff;--ink:#17181a;--soft:#55575c;--line:rgb(217,217,217)}
:host([dark]){--bg:#161716;--ink:#fff;--soft:rgb(217,217,217);--line:#55575c}
.bar{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;max-width:calc(100vw - 56px);box-sizing:border-box;padding:8px 12px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink)}
button,input{font:inherit;color:inherit;background:none;border:0;margin:0;padding:0}
button{cursor:pointer}button:active{opacity:.55}button:disabled{cursor:progress}
:focus-visible{outline:2px solid var(--ink);outline-offset:2px;border-radius:4px}
.sw{display:flex;gap:8px;align-items:center;font-weight:600}
.tr{width:28px;height:16px;border-radius:8px;border:1px solid var(--soft);box-sizing:border-box;padding:2px}
.tr i{display:block;width:10px;height:10px;border-radius:5px;background:var(--soft);transition:transform .15s}
[aria-checked=true] .tr{background:var(--ink)}[aria-checked=true] .tr i{background:var(--bg);transform:translateX(12px)}
.busy .tr{animation:p .6s infinite alternate}@keyframes p{to{opacity:.35}}
.soft{color:var(--soft)}label{display:flex;gap:5px;align-items:center;color:var(--soft)}
input{width:44px;padding:1px 4px;border:1px solid var(--line);border-radius:4px;color:var(--ink)}
.jump{text-decoration:underline;text-underline-offset:3px}
@media (prefers-reduced-motion:reduce){.tr i{transition:none}.busy .tr{animation:none;opacity:.5}}`
		function build() {
			const host = document.createElement("div")
			host.id = "aa-frontier"
			const root = host.attachShadow({ mode: "open" })
			root.innerHTML = `<style>${CSS}</style><div class="bar" role="group" aria-label="Frontier filter">
<button class="sw" role="switch" title="Off: Artificial Analysis's own view, every company"><span class="tr"><i></i></span><span>OpenAI + Anthropic frontier</span></button>
<span class="soft count" role="status"></span>
<label title="Keep a model if its score is within this many index points of the best score at the same cost or less. 0 = the frontier only.">within <input type="number" min="0" max="100" step="1" aria-label="Closeness in index points"> pts</label>
<button class="jump" title="Scroll to score against cost per task">Go to chart</button></div>`
			const $ = (q) => root.querySelector(q)
			$(".sw").onclick = () => { if (state.busy) return; state.on = !state.on; state.tries = 0; run(state.on ? apply : restore) }
			$("input").onchange = (e) => {
				const n = parseFloat(e.target.value)
				try { n >= 0 && n <= 100 ? localStorage.setItem(KEY, n) : localStorage.removeItem(KEY) } catch {}
				state.on = true
				run(apply)
			}
			$(".jump").onclick = () => { const c = chart(); if (c) c.scrollIntoView({ behavior: "smooth" }) }
			return { host, $ }
		}
		function draw() {
			if (!ui) ui = build()
			if (!ui.host.isConnected) document.body.appendChild(ui.host)
			ui.host.toggleAttribute("dark", document.documentElement.classList.contains("dark"))
			const { $ } = ui, bad = !!state.error
			$(".bar").classList.toggle("busy", state.busy)
			$(".sw").setAttribute("aria-checked", state.on)
			$(".sw").disabled = state.busy
			$("label").style.display = $(".jump").style.display = bad ? "none" : ""
			if (ui.host.shadowRoot.activeElement !== $("input")) $("input").value = closeness()
			$(".count").textContent = bad ? `Not filtering: ${state.error}. Artificial Analysis probably changed this page.` : state.busy ? "Updating…" : state.on ? (state.mine ? `${state.shown} of ${state.total} shown` : "Reading models…") : "Showing everything"
		}

		// The page can arrive late, be left and come back to without a reload, or rebuild its list: check once a second.
		async function tick() {
			if (!PAGE.test(location.pathname)) {
				if (ui) ui.host.remove()
				Object.assign(state, { on: true, mine: null, before: null, tries: 0, since: 0, error: "" })
				delete document.documentElement.dataset[MARK]
				return
			}
			if (!state.since) state.since = Date.now()
			if (state.busy) return
			const s = find()
			if (!s) {
				if (Date.now() - state.since > WAIT_MS && !state.error) await run(async () => { throw new Error("couldn't find its model data") })
				else draw()
				return
			}
			if (state.on && s.ctx.allRows !== state.mine) {
				// the page rebuilt its list (or an earlier try failed): filter again, but never fight it in a loop
				if (Date.now() - state.last > 20000) state.tries = 0
				if (state.tries >= 5) return state.error ? draw() : run(async () => { throw new Error("the page keeps undoing it") })
				state.tries++
				state.last = Date.now()
				await run(apply)
			} else draw()
		}
		document.documentElement.dataset[MARK] = "waiting"
		tick()
		setInterval(tick, 1000)
	}

	const code = `(${page})((${window.AAFrontier.make})(),${JSON.stringify(MARK)})`
	try { typeof GM_addElement === "function" ? GM_addElement(document.documentElement, "script", { textContent: code }) : document.documentElement.appendChild(Object.assign(document.createElement("script"), { textContent: code })) } catch (e) { console.error("[AA frontier]", e) }
	// if the site ever blocks the script above, say so instead of doing nothing
	setTimeout(() => {
		if (document.documentElement.dataset[MARK] || !/\/agents\/coding-agents\/?$/.test(location.pathname)) return
		const n = document.createElement("div")
		n.textContent = "Frontier filter is off: Artificial Analysis blocked it from reading this page."
		n.style.cssText = "position:fixed;left:16px;bottom:16px;z-index:40;padding:8px 12px;border:1px solid rgb(217,217,217);border-radius:8px;background:#fff;color:#17181a;font:13px/1.4 system-ui"
		document.body.appendChild(n)
	}, 3000)
})()
