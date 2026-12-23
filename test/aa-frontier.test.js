import { expect, test } from "bun:test"
import "../userscripts/aa-frontier/00-core.js"

const core = globalThis.AAFrontier
const row = (id, slug, score, cost, extra = {}) => ({
	id, shortLabel: `Tool ${slug} - ${id}`, agentName: `Tool ${slug}`, agentCreator: { slug }, modelCreators: [{ slug }],
	indexScore: score / 100, mean: { costUsd: cost, agentWallTimeSec: 600 }, ...extra,
})

test("keeps what is within the closeness of the best score at that cost or less", () => {
	const rows = [row("cheap", "openai", 40, 1), row("near", "anthropic", 37, 2), row("far", "openai", 36.9, 2), row("top", "anthropic", 60, 5)]
	expect(core.nearFrontier(rows, 3).map((e) => e.id)).toEqual(["cheap", "near", "top"])
	expect(core.nearFrontier(rows, 0).map((e) => e.id)).toEqual(["cheap", "top"])
})

test("other companies neither show nor set the frontier", () => {
	const rows = [row("other", "acme", 90, 0.1), row("mine", "openai", 40, 1), row("mixed", "openai", 80, 1, { modelCreators: [{ slug: "openai" }, { slug: "acme" }] })]
	expect(core.nearFrontier(rows).map((e) => e.id)).toEqual(["mine"])
})

test("rows without a score or cost are counted as unusable, so a moved field shows up", () => {
	const rows = [row("a", "openai", 40, 1), row("b", "anthropic", 50, 1, { mean: { price: 1 } })]
	expect(core.usable(rows)).toEqual([["openai", 1], ["anthropic", 0]])
})

test("labels drop the tool's name and add minutes", () => {
	const kept = core.nearFrontier([row("x", "openai", 40, 1), row("y", "anthropic", 50, 2, { mean: { costUsd: 2 } })])
	expect(kept.map((e) => core.shortName(e, kept))).toEqual(["x · 10 min", "y"])
})
