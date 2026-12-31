/**
 * 自定义 OpenAI 兼容视频生成 Adapter
 * 适用于任意提供 OpenAI 风格视频接口的服务（自建网关 / 中转站 / 本地服务）：
 * - 提交: POST {baseUrl}/v1/videos
 *         { model, prompt, duration, ratio, image_url?, last_frame_url?,
 *           reference_images?, reference_videos?, generate_audio? }
 * - 轮询: GET  {baseUrl}/v1/videos/{task_id}
 *         状态字段兼容 status/state，取值兼容
 *         queued/pending/processing/running/completed/succeeded/success/failed/error
 * - 结果地址兼容 url / video_url / output.url / data[0].url / content.url
 *
 * baseUrl 可填服务根地址（http://127.0.0.1:19735）或带 /v1 的地址，
 * joinProviderUrl 会自动补齐且不重复。模型名完全由用户配置决定，不做白名单限制。
 */
import type {
  VideoProviderAdapter,
  ProviderRequest,
  AIConfig,
  VideoGenerationRecord,
  VideoGenResponse,
  VideoPollResponse,
} from './types'
import { joinProviderUrl } from './url'

function parseUrlArray(raw?: string | null): string[] {
  if (!raw) return []
  try {
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? arr.filter((u) => typeof u === 'string' && u.trim()) : []
  } catch {
    return []
  }
}

function findVideoUrl(result: any): string | null {
  if (!result || typeof result !== 'object') return null
  const candidates = [
    result.video_url,
    result.url,
    result.output?.url,
    result.output?.video_url,
    result.content?.url,
    result.data?.[0]?.url,
    result.data?.[0]?.video_url,
    result.task?.content?.url,
    result.task?.video_url,
  ]
  for (const c of candidates) {
    if (typeof c === 'string' && /^https?:\/\//.test(c)) return c
  }
  return null
}

function statusOf(result: any): string {
  const raw = result?.status ?? result?.state ?? result?.task?.status ?? result?.task?.state ?? ''
  return String(raw).toLowerCase()
}

function errorOf(result: any): string {
  const err = result?.error ?? result?.task?.error
  if (!err) return 'Video generation failed'
  if (typeof err === 'string') return err
  return err.message || JSON.stringify(err)
}

export class OpenAICompatibleVideoAdapter implements VideoProviderAdapter {
  provider = 'openai-compatible'

  buildGenerateRequest(config: AIConfig, record: VideoGenerationRecord): ProviderRequest {
    const model = (record.model || config.model || '').trim()
    if (!model) {
      throw new Error('自定义视频服务需要填写模型名（设置页 AI 配置中添加）')
    }
    const prompt = (record.prompt || '').trim()
    if (!prompt) throw new Error('视频生成需要提示词')

    const body: Record<string, unknown> = { model, prompt }
    const duration = Math.round(Number(record.duration || 0))
    if (Number.isFinite(duration) && duration > 0) body.duration = duration
    if (record.aspectRatio) body.ratio = record.aspectRatio
    if (record.resolution) body.resolution = record.resolution
    if (record.seed != null) body.seed = record.seed
    if (record.generateAudio != null) body.generate_audio = Boolean(record.generateAudio)
    if (record.watermark != null) body.watermark = Boolean(record.watermark)

    const firstFrame = (record.firstFrameUrl || record.imageUrl || '').trim()
    if (firstFrame) body.image_url = firstFrame
    const lastFrame = (record.lastFrameUrl || '').trim()
    if (lastFrame) body.last_frame_url = lastFrame
    const refImages = parseUrlArray(record.referenceImageUrls)
    if (refImages.length) body.reference_images = refImages
    const refVideos = parseUrlArray(record.referenceVideoUrls)
    if (refVideos.length) body.reference_videos = refVideos
    const refAudios = parseUrlArray(record.referenceAudioUrls)
    if (refAudios.length) body.reference_audios = refAudios

    return {
      url: joinProviderUrl(config.baseUrl, '/v1', '/videos'),
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body,
    }
  }

  parseGenerateResponse(result: any): VideoGenResponse {
    const videoUrl = findVideoUrl(result)
    const status = statusOf(result)
    const taskId = result?.id ?? result?.task_id ?? result?.task?.id
    if (videoUrl && (!status || ['completed', 'succeeded', 'success', 'done'].includes(status))) {
      return {
        isAsync: false,
        videoUrl,
        taskId: taskId == null ? undefined : String(taskId),
        duration: result?.duration ?? result?.task?.duration,
      }
    }
    if (taskId != null && taskId !== '') {
      return { isAsync: true, taskId: String(taskId) }
    }
    throw new Error(`自定义视频服务响应里没有任务 id 或视频地址: ${JSON.stringify(result).slice(0, 300)}`)
  }

  buildPollRequest(config: AIConfig, taskId: string): ProviderRequest {
    return {
      url: joinProviderUrl(config.baseUrl, '/v1', `/videos/${encodeURIComponent(taskId)}`),
      method: 'GET',
      headers: {
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: undefined,
    }
  }

  parsePollResponse(result: any): VideoPollResponse {
    const status = statusOf(result)
    if (['completed', 'succeeded', 'success', 'done'].includes(status)) {
      return {
        status: 'completed',
        videoUrl: findVideoUrl(result) || undefined,
        duration: result?.duration ?? result?.task?.duration,
      }
    }
    if (['failed', 'error', 'cancelled', 'canceled'].includes(status)) {
      return { status: 'failed', error: errorOf(result) }
    }
    // 无状态字段但已带视频地址，视为完成
    const videoUrl = findVideoUrl(result)
    if (!status && videoUrl) return { status: 'completed', videoUrl }
    return { status: 'processing' }
  }

  extractVideoUrl(result: any): string | null {
    return findVideoUrl(result)
  }
}
