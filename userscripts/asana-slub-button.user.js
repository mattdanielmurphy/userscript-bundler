// ==UserScript==
// @name        Asana: Open in Slub Code button
// @author      Matthew Daniel Murphy
// @description Adds a ▶ button beside the assignee and due date on Asana board cards that opens the card's Slub Code thread
// @version     1.0
// @match       https://app.asana.com/*
// @grant       none
// ==/UserScript==

;(() => {
	"use strict"

	// Card notes are read with the signed-in Asana session (same origin), one request per project.
	const LINK_RE = /href="(https:\/\/open\.slub\.cc\/t\/[^"]+)"/
	const REFRESH_MS = 60_000
	const BTN_CLASS = "slub-open-btn"
	const links = new Map() // taskId -> url | null
	const loaded = new Map() // projectId -> timestamp
	const pending = new Set()

	const style = document.createElement("style")
	style.textContent = `
		.${BTN_CLASS} {
			width: 24px; height: 24px; margin-left: 4px; padding: 0;
			display: inline-flex; align-items: center; justify-content: center;
			border: 1px dashed currentColor; border-radius: 50%;
			background: transparent; color: inherit; opacity: .55; cursor: pointer;
			font-size: 10px; line-height: 1; flex: none; text-decoration: none;
		}
		.${BTN_CLASS}:hover { opacity: 1; border-style: solid; }
		.${BTN_CLASS}:active { transform: scale(.9); }
	`
	document.documentElement.appendChild(style)

	const projectIdFromUrl = () => location.pathname.match(/\/project\/(\d+)/)?.[1]

	const taskIdOf = (card) => {
		const key = Object.keys(card).find((k) => k.startsWith("__reactFiber"))
		let fiber = key && card[key]
		for (let i = 0; fiber && i < 15; i++, fiber = fiber.return) {
			const raw = fiber.memoizedProps?.taskId
			const id = String(typeof raw === "object" ? raw?.id ?? "" : raw ?? "")
			if (/^\d+$/.test(id)) return id
		}
		return null
	}

	const loadProject = async (projectId) => {
		if (pending.has(projectId)) return
		pending.add(projectId)
		try {
			let url = `/api/1.0/projects/${projectId}/tasks?opt_fields=html_notes&limit=100`
			while (url) {
				const res = await fetch(url, { credentials: "include" })
				if (!res.ok) throw new Error(`Asana ${res.status}`)
				const json = await res.json()
				for (const t of json.data) links.set(t.gid, t.html_notes?.match(LINK_RE)?.[1] ?? null)
				const offset = json.next_page?.offset
				url = offset
					? `/api/1.0/projects/${projectId}/tasks?opt_fields=html_notes&limit=100&offset=${offset}`
					: null
			}
			loaded.set(projectId, Date.now())
		} catch (err) {
			console.warn("[slub-button]", err)
			loaded.set(projectId, Date.now()) // back off until next refresh
		} finally {
			pending.delete(projectId)
		}
		decorate()
	}

	const loadTask = async (taskId) => {
		links.set(taskId, null)
		try {
			const res = await fetch(`/api/1.0/tasks/${taskId}?opt_fields=html_notes`, { credentials: "include" })
			const json = await res.json()
			links.set(taskId, json.data?.html_notes?.match(LINK_RE)?.[1] ?? null)
			decorate()
		} catch (err) {
			console.warn("[slub-button]", err)
		}
	}

	const makeButton = (url) => {
		const btn = document.createElement("a")
		btn.className = BTN_CLASS
		btn.textContent = "▶"
		btn.title = "Open in Slub Code"
		btn.setAttribute("aria-label", "Open in Slub Code")
		btn.href = url
		btn.target = "_blank"
		btn.rel = "noopener"
		btn.draggable = false
		const stop = (e) => e.stopPropagation()
		btn.addEventListener("mousedown", stop)
		btn.addEventListener("pointerdown", stop)
		btn.addEventListener("click", (e) => {
			e.stopPropagation()
			btn.style.opacity = "1"
		})
		return btn
	}

	const decorate = () => {
		const projectId = projectIdFromUrl()
		if (projectId && (!loaded.has(projectId) || Date.now() - loaded.get(projectId) > REFRESH_MS)) {
			loadProject(projectId)
		}
		for (const card of document.querySelectorAll(".BoardCard-draggableCard")) {
			const slot = card.querySelector(".BoardCardLayout-assigneeDueDate")
			if (!slot) continue
			const taskId = taskIdOf(card)
			const existing = slot.querySelector(`.${BTN_CLASS}`)
			if (!taskId) continue
			if (!links.has(taskId) && !pending.size && loaded.has(projectId)) loadTask(taskId)
			const url = links.get(taskId)
			if (!url) {
				existing?.remove()
				continue
			}
			if (existing) {
				if (existing.href !== url) existing.href = url
				continue
			}
			slot.appendChild(makeButton(url))
		}
	}

	let scheduled = false
	const schedule = () => {
		if (scheduled) return
		scheduled = true
		setTimeout(() => {
			scheduled = false
			decorate()
		}, 100)
	}

	const start = () => {
		new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true })
		schedule()
	}
	if (document.body) start()
	else document.addEventListener("DOMContentLoaded", start)
})()
