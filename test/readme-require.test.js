// Guards the bug from 2026-12-01: README's master userscript @required userscript_bundle.js,
// that gitignored copy vanished, and every userscript silently stopped running.
import { test } from "bun:test"
import assert from "node:assert"
import fs from "node:fs"
import path from "node:path"

const root = path.join(import.meta.dir, "..")

test("README master @requires the canonical bundle the bundler writes", () => {
	const readme = fs.readFileSync(path.join(root, "README.md"), "utf8")
	const req = readme.match(/@require\s+file:\/\/(\S+)/)
	assert.ok(req, "README has a file:// @require line")
	const bundler = fs.readFileSync(path.join(root, "bundler.cjs"), "utf8")
	const out = bundler.match(/const OUTPUT_FILE = "([^"]+)"/)[1]
	assert.strictEqual(path.basename(req[1]), out, "README @require matches bundler OUTPUT_FILE")
	assert.strictEqual(out, "userscript_bundle.user.js")
	assert.ok(fs.existsSync(path.join(root, out)), "canonical bundle exists on disk")
})
