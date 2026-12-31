import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { DATA_ROOT } from '../src/utils/paths.js'
import { prepareDualFaceReferences } from '../src/services/character-stylings.js'
import { buildContactSheetFilter, parseFfprobeJson, resolveSafeStaticPath } from '../src/routes/mediaTools.js'

describe('KinoLab media tools & dual-reference face lock', () => {
  it('guards static paths against traversal and external URLs', () => {
    assert.equal(resolveSafeStaticPath('https://evil.com/a.mp4'), null)
    assert.equal(resolveSafeStaticPath('/static/../../etc/passwd'), null)
    assert.equal(resolveSafeStaticPath('data/secret.sqlite3'), null)
    const ok = resolveSafeStaticPath('/static/uploads/test.mp4?v=1')
    assert.ok(ok)
    assert.equal(ok.rel, 'static/uploads/test.mp4')
    assert.ok(ok.abs.startsWith(path.resolve(DATA_ROOT) + path.sep))
  })

  it('parses ffprobe JSON specs cleanly', () => {
    const specs = parseFfprobeJson(JSON.stringify({
      format: { duration: '8.24' },
      streams: [
        { codec_type: 'video', codec_name: 'h264', width: 1280, height: 720, avg_frame_rate: '24000/1001' },
        { codec_type: 'audio', codec_name: 'aac' },
      ],
    }))
    assert.equal(specs.width, 1280)
    assert.equal(specs.height, 720)
    assert.equal(specs.aspect_ratio, '16:9')
    assert.equal(specs.fps, 23.98)
    assert.equal(specs.duration_sec, 8.24)
    assert.equal(specs.has_audio, true)
    assert.equal(specs.video_codec, 'h264')
  })

  it('builds tile=2x2 contact sheet filter graph for 1-4 images', () => {
    assert.match(buildContactSheetFilter(1), /tile=1x1/)
    assert.match(buildContactSheetFilter(2), /tile=2x1/)
    assert.match(buildContactSheetFilter(4), /tile=2x2/)
  })

  it('generates lightweight full + face close-up dual references via sharp', async () => {
    const tmpRel = 'static/images/_unit_dual_ref_test.png'
    const tmpAbs = path.join(DATA_ROOT, tmpRel)
    fs.mkdirSync(path.dirname(tmpAbs), { recursive: true })
    await sharp({ create: { width: 1600, height: 900, channels: 3, background: { r: 120, g: 120, b: 120 } } }).png().toFile(tmpAbs)

    let refs: string[] = []
    try {
      refs = await prepareDualFaceReferences(`/${tmpRel}`)
      assert.equal(refs.length, 2)
      const fullMeta = await sharp(path.join(DATA_ROOT, refs[0]!)).metadata()
      const faceMeta = await sharp(path.join(DATA_ROOT, refs[1]!)).metadata()
      assert.ok((fullMeta.width || 9999) <= 1000)
      assert.ok((faceMeta.width || 9999) <= 800)
    } finally {
      fs.rmSync(tmpAbs, { force: true })
      for (const r of refs) fs.rmSync(path.join(DATA_ROOT, r), { force: true })
    }
  })
})
