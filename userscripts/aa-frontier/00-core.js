// The one rule for "worth looking at" on Artificial Analysis's Coding Agent Index. No model names or ids in here.
// Used by the userscript (01-frontier.js, which also runs this in the page) and by ai-os scripts/coding_frontier.ts
// (the file the daily model check reads), so both always agree.
;(function (g) {
	function make() {
		const COMPANIES = ["openai", "anthropic"], DEFAULT_CLOSENESS = 3
		const num = (v) => typeof v === "number" && isFinite(v)
		const ours = (c) => !!c && COMPANIES.includes(c.slug)
		// AA row → plain numbers; null when it isn't usable. Both the tool and every model in it must be from the two companies.
		function toEntry(r) {
			if (!r || !r.id || !r.mean || !ours(r.agentCreator) || !(r.modelCreators || []).length || !r.modelCreators.every(ours)) return null
			if (r.isUnavailable || !num(r.indexScore) || !num(r.mean.costUsd) || r.mean.costUsd <= 0) return null
			const m = r.model || {}, label = r.shortLabel || r.displayLabel || r.id
			return {
				id: r.id, company: r.modelCreators[0].slug, agent: r.agentName, label,
				model: (m.release && m.release.shortName) || m.name || label, effort: (m.effort && m.effort.slug) || null,
				score: r.indexScore * 100, cost: r.mean.costUsd, minutes: num(r.mean.agentWallTimeSec) ? r.mean.agentWallTimeSec / 60 : null,
			}
		}
		// Kept when within `closeness` index points of the best score at that cost or less. Cheapest first.
		function nearFrontier(rows, closeness = DEFAULT_CLOSENESS) {
			const all = rows.map(toEntry).filter(Boolean).sort((a, b) => a.cost - b.cost || b.score - a.score)
			return all.map((e) => {
				const best = Math.max(...all.filter((q) => q.cost <= e.cost).map((q) => q.score))
				return { ...e, behind: best - e.score }
			}).filter((e) => e.behind <= closeness + 1e-9)
		}
		const usable = (rows) => COMPANIES.map((c) => [c, rows.map(toEntry).filter((e) => e && e.company === c).length])
		// "Claude Code - Claude Opus 5.6 (high)" → "Claude Opus 5.6 (high) · 18 min"; the tool's name stays if a company has more than one here.
		function shortName(e, kept) {
			const tools = new Set(kept.filter((k) => k.company === e.company).map((k) => k.agent))
			const name = tools.size === 1 && e.label.startsWith(e.agent + " - ") ? e.label.slice(e.agent.length + 3) : e.label
			return e.minutes == null ? name : `${name} · ${Math.max(1, Math.round(e.minutes))} min`
		}
		return { COMPANIES, DEFAULT_CLOSENESS, toEntry, nearFrontier, usable, shortName }
	}
	g.AAFrontier = Object.assign(make(), { make })
})(typeof window !== "undefined" ? window : globalThis)
