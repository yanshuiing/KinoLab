import { describe, it } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { parsePositiveId } from "../src/utils/response.js"
import { DATA_ROOT } from "../src/utils/paths.js"
import { scanOrphanedMedia } from "../src/services/storage-gc.js"
import { extractDialogueFromDescription } from "../src/services/subtitle.js"

describe("KinoLab global audit hardening", () => {
  it("parsePositiveId rejects invalid, zero, negative, float, and non-numeric IDs", () => {
    assert.equal(parsePositiveId(undefined), null)
    assert.equal(parsePositiveId(""), null)
    assert.equal(parsePositiveId("0"), null)
    assert.equal(parsePositiveId("-5"), null)
    assert.equal(parsePositiveId("12.3"), null)
    assert.equal(parsePositiveId("abc"), null)
    assert.equal(parsePositiveId("12abc"), null)
    assert.equal(parsePositiveId("42"), 42)
  })

  it("storage-gc scans static/qc and static/images/refs buckets cleanly", async () => {
    const qcDir = path.join(DATA_ROOT, "static", "qc")
    const refsDir = path.join(DATA_ROOT, "static", "images", "refs")
    fs.mkdirSync(qcDir, { recursive: true })
    fs.mkdirSync(refsDir, { recursive: true })
    const qcFile = path.join(qcDir, "_audit_orphan_qc.jpg")
    const refFile = path.join(refsDir, "_audit_orphan_ref.jpg")
    fs.writeFileSync(qcFile, "x")
    fs.writeFileSync(refFile, "x")
    const oldTime = new Date(Date.now() - 48 * 3600 * 1000)
    fs.utimesSync(qcFile, oldTime, oldTime)
    fs.utimesSync(refFile, oldTime, oldTime)
    try {
      const res = await scanOrphanedMedia({ minAgeMs: 1000 })
      const rels = new Set(res.items.map(i => i.relativePath))
      assert.ok(rels.has("static/qc/_audit_orphan_qc.jpg"))
      assert.ok(rels.has("static/images/refs/_audit_orphan_ref.jpg"))
    } finally {
      fs.rmSync(qcFile, { force: true })
      fs.rmSync(refFile, { force: true })
    }
  })

  it("subtitle extractor parses unquoted screenplay dialogue format cleanly", () => {
    const lines = extractDialogueFromDescription("苏晚：（压低声音，递出信封）三年前失火案，监控里不是馆长。\n林深：（盯着火漆）那你找我干什么？")
    assert.equal(lines.length, 2)
    assert.equal(lines[0].speaker, "苏晚")
    assert.equal(lines[1].speaker, "林深")
  })
})
