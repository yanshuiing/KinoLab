import { Hono } from 'hono'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { v4 as uuidv4 } from 'uuid'
import { DATA_ROOT } from '../utils/paths.js'
import { checkFfmpegSuite, ffmpegPath, ffprobePath } from '../utils/ffmpeg.js'
import { badRequest, success } from '../utils/response.js'

const QC_REL_DIR = 'static/qc'

/** Resolve a /static/... or static/... path strictly inside DATA_ROOT */
export function resolveSafeStaticPath(inputUrl: string): { rel: string; abs: string } | null {
  if (typeof inputUrl !== 'string') return null
  const trimmed = inputUrl.trim().split('?')[0]!.split('#')[0]!
  if (!trimmed || /^https?:\/\//i.test(trimmed)) return null
  const rel = trimmed.replace(/^\/+/, '')
  if (!rel.startsWith('static/')) return null
  const rootResolved = path.resolve(DATA_ROOT)
  const abs = path.resolve(rootResolved, rel)
  if (!abs.startsWith(rootResolved + path.sep)) return null
  return { rel, abs }
}

function runBin(bin: string, args: string[], timeoutMs = 45_000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    let stdout = ''
    let stderr = ''
    let child
    try {
      child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    } catch (err) {
      reject(err)
      return
    }
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL') } catch { /* ignore */ }
      reject(new Error(`命令超时 (${Math.round(timeoutMs / 1000)}s)`))
    }, timeoutMs)
    child.stdout?.on("data", (d) => { stdout += d.toString() })
    child.stderr?.on("data", (d) => { stderr += d.toString() })
    child.on("error", (err) => { clearTimeout(timer); reject(err) })
    child.on("close", (code) => { clearTimeout(timer); resolve({ code: code ?? 1, stdout, stderr }) })
  })
}

export interface VideoInspectSpecs {
  width: number
  height: number
  aspect_ratio: string
  fps: number
  duration_sec: number
  video_codec: string
  has_audio: boolean
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a))
  let y = Math.abs(Math.round(b))
  while (y) {
    const t = y
    y = x % y
    x = t
  }
  return x || 1
}

function parseFrameRate(raw?: string): number {
  if (!raw) return 0
  if (raw.includes('/')) {
    const [n, d] = raw.split('/').map(Number)
    if (Number.isFinite(n) && Number.isFinite(d) && d > 0) return Math.round((n / d) * 100) / 100
  }
  const v = Number(raw)
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0
}

export function parseFfprobeJson(rawJson: string): VideoInspectSpecs {
  const data = JSON.parse(rawJson || '{}') as {
    format?: { duration?: string }
    streams?: Array<{
      codec_type?: string
      codec_name?: string
      width?: number
      height?: number
      avg_frame_rate?: string
      r_frame_rate?: string
      duration?: string
    }>
  }
  const streams = Array.isArray(data.streams) ? data.streams : []
  const video = streams.find(s => s.codec_type === 'video')
  const hasAudio = streams.some(s => s.codec_type === 'audio')
  const width = Number(video?.width || 0)
  const height = Number(video?.height || 0)
  const g = width > 0 && height > 0 ? gcd(width, height) : 1
  const aspectRatio = width > 0 && height > 0 ? `${Math.round(width / g)}:${Math.round(height / g)}` : ''
  const durationRaw = Number(video?.duration || data.format?.duration || 0)
  const fps = parseFrameRate(video?.avg_frame_rate && video.avg_frame_rate !== '0/0' ? video.avg_frame_rate : video?.r_frame_rate)
  return {
    width,
    height,
    aspect_ratio: aspectRatio,
    fps,
    duration_sec: Number.isFinite(durationRaw) ? Math.round(durationRaw * 100) / 100 : 0,
    video_codec: String(video?.codec_name || ''),
    has_audio: hasAudio,
  }
}

export function buildContactSheetFilter(inputCount: number, cellW = 720, cellH = 960): string {
  const count = Math.max(1, Math.min(4, inputCount))
  const scaleExpr = `scale=${cellW}:${cellH}:force_original_aspect_ratio=decrease,pad=${cellW}:${cellH}:(ow-iw)/2:(oh-ih)/2:color=#111113,setsar=1`
  const parts: string[] = []
  const labels: string[] = []
  for (let i = 0; i < count; i++) {
    parts.push(`[${i}:v]${scaleExpr}[v${i}]`)
    labels.push(`[v${i}]`)
  }
  const tileLayout = count === 1 ? '1x1' : count === 2 ? '2x1' : '2x2'
  return `${parts.join(';')};${labels.join('')}concat=n=${count}:v=1:a=0,tile=${tileLayout}`
}

const app = new Hono()

// POST /media-tools/contact-sheet — Tile 1–4 local images into a 2x2 QC contact sheet
app.post('/contact-sheet', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  const urls: string[] = Array.isArray(body.urls) ? body.urls.slice(0, 4) : []
  if (!urls.length) return badRequest(c, '请提供 1–4 张本地图片路径')

  const resolved = urls.map(resolveSafeStaticPath).filter((x): x is { rel: string; abs: string } => Boolean(x && fs.existsSync(x.abs)))
  if (!resolved.length) return badRequest(c, '未找到可用的本地图片文件')

  const suite = await checkFfmpegSuite()
  if (!suite.ffmpeg || !ffmpegPath) return badRequest(c, '当前环境 FFmpeg 不可用')

  const outDir = path.join(DATA_ROOT, QC_REL_DIR)
  fs.mkdirSync(outDir, { recursive: true })
  const outName = `sheet-${uuidv4().slice(0, 12)}.jpg`
  const outRel = `${QC_REL_DIR}/${outName}`
  const outAbs = path.join(DATA_ROOT, outRel)

  const cellW = body.aspect === 'landscape' ? 960 : 720
  const cellH = body.aspect === 'landscape' ? 540 : 960
  const args: string[] = ['-v', 'error', '-y']
  for (const r of resolved) args.push('-i', r.abs)
  args.push('-filter_complex', buildContactSheetFilter(resolved.length, cellW, cellH), '-frames:v', '1', '-q:v', '3', outAbs)

  const res = await runBin(ffmpegPath, args)
  if (res.code !== 0 || !fs.existsSync(outAbs)) {
    return badRequest(c, `拼图生成失败: ${res.stderr.slice(0, 200)}`)
  }
  return success(c, { url: `/${outRel}`, path: outRel, count: resolved.length })
})

// POST /media-tools/inspect-video — Measure specs + extract first frame + 10% composition grid + 2fps 4x3 sheet
app.post('/inspect-video', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  const target = resolveSafeStaticPath(body.url || '')
  if (!target || !fs.existsSync(target.abs)) return badRequest(c, '仅支持分析存在于本地存储目录内的参考视频')

  const suite = await checkFfmpegSuite()
  if (!suite.ffmpeg || !suite.ffprobe || !ffmpegPath || !ffprobePath) {
    return badRequest(c, '当前环境 FFmpeg / FFprobe 不可用')
  }

  const probe = await runBin(ffprobePath, [
    '-v', 'error',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    target.abs,
  ])
  if (probe.code !== 0) return badRequest(c, `视频解析失败: ${probe.stderr.slice(0, 200)}`)
  const specs = parseFfprobeJson(probe.stdout)

  const outDir = path.join(DATA_ROOT, QC_REL_DIR)
  fs.mkdirSync(outDir, { recursive: true })
  const token = uuidv4().slice(0, 12)
  const firstRel = `${QC_REL_DIR}/v-${token}-first.jpg`
  const gridRel = `${QC_REL_DIR}/v-${token}-grid.jpg`
  const sheetRel = `${QC_REL_DIR}/v-${token}-sheet.jpg`
  const firstAbs = path.join(DATA_ROOT, firstRel)
  const gridAbs = path.join(DATA_ROOT, gridRel)
  const sheetAbs = path.join(DATA_ROOT, sheetRel)

  const [r1, r2, r3] = await Promise.all([
    runBin(ffmpegPath, ['-v', 'error', '-y', '-i', target.abs, '-frames:v', '1', '-q:v', '3', firstAbs]),
    runBin(ffmpegPath, ['-v', 'error', '-y', '-i', target.abs, '-vf', 'drawgrid=w=iw/10:h=ih/10:t=2:c=white@0.48', '-frames:v', '1', '-q:v', '3', gridAbs]),
    runBin(ffmpegPath, ['-v', 'error', '-y', '-i', target.abs, '-vf', 'fps=2,scale=480:-2,tile=4x3', '-frames:v', '1', '-q:v', '3', sheetAbs]),
  ])

  if (r1.code !== 0 || r2.code !== 0 || r3.code !== 0) {
    return badRequest(c, `抽帧失败: ${(r1.stderr || r2.stderr || r3.stderr).slice(0, 200)}`)
  }

  return success(c, {
    specs,
    first_frame_url: fs.existsSync(firstAbs) ? `/${firstRel}` : null,
    grid_frame_url: fs.existsSync(gridAbs) ? `/${gridRel}` : null,
    sheet_url: fs.existsSync(sheetAbs) ? `/${sheetRel}` : null,
  })
})

export default app
