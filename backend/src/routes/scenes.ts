import { Hono } from 'hono'
import { and, eq } from 'drizzle-orm'
import { db, getInsertId, schema } from '../db/index.js'
import { success, created, badRequest, now } from '../utils/response.js'
import { generateImage } from '../services/generation.js'
import { getDramaStylePrompt } from '../services/style-preset.js'
import { ensureSceneFinalPrompt } from '../services/final-prompt.js'
import { logTaskError, logTaskProgress, logTaskStart, logTaskSuccess } from '../utils/task-logger.js'

const app = new Hono()

// POST /scenes — 手动新增场景（传入 episode_id 时关联到该集）
app.post('/', async (c) => {
  const body = await c.req.json()
  if (!body.drama_id) return badRequest(c, 'drama_id 必填')
  if (!body.location?.trim()) return badRequest(c, '地点必填')
  const ts = now()
  const res = await db.insert(schema.scenes).values({
    dramaId: body.drama_id,
    episodeId: body.episode_id,
    location: body.location.trim(),
    time: body.time || '',
    prompt: body.prompt || body.description || body.location,
    lighting: body.lighting || '',
    createdAt: ts,
    updatedAt: ts,
  })
  const sceneId = getInsertId(res)
  if (body.episode_id) {
    const existing = await db.select().from(schema.episodeScenes)
      .where(and(eq(schema.episodeScenes.episodeId, Number(body.episode_id)), eq(schema.episodeScenes.sceneId, sceneId)))
    if (!existing.length) {
      await db.insert(schema.episodeScenes).values({ episodeId: Number(body.episode_id), sceneId, createdAt: ts })
    }
  }
  const [result] = await db.select().from(schema.scenes)
    .where(eq(schema.scenes.id, sceneId))
  return created(c, result)
})

// PUT /scenes/:id
app.put('/:id', async (c) => {
  const id = Number(c.req.param('id'))
  const body = await c.req.json()
  const updates: Record<string, any> = { updatedAt: now() }
  if (body.location !== undefined) updates.location = body.location
  if (body.time !== undefined) updates.time = body.time
  if (body.prompt !== undefined) updates.prompt = body.prompt
  if (body.description !== undefined) updates.prompt = body.description
  if (body.lighting !== undefined) updates.lighting = body.lighting
  // 用户上传场景图：直接写入图片地址与本地路径
  const uploadedImage = body.image_url ?? body.imageUrl
  if (uploadedImage !== undefined) {
    updates.imageUrl = uploadedImage
    if (uploadedImage) updates.status = 'completed'
  }
  if (body.local_path !== undefined) updates.localPath = body.local_path
  else if (body.localPath !== undefined) updates.localPath = body.localPath
  // 手动编辑最终提示词时以传入值为准；未传入则保留原值（修改信息时不再自动置空）
  if (body.final_prompt !== undefined) updates.finalPrompt = body.final_prompt || null
  else if (body.finalPrompt !== undefined) updates.finalPrompt = body.finalPrompt || null
  await db.update(schema.scenes).set(updates).where(eq(schema.scenes.id, id))
  return success(c)
})

// POST /scenes/:id/generate-image
app.post('/:id/generate-image', async (c) => {
  const id = Number(c.req.param('id'))
  const body = await c.req.json()
  const [scene] = await db.select().from(schema.scenes).where(eq(schema.scenes.id, id))
  if (!scene) return badRequest(c, '场景不存在')
  if (!body.episode_id) return badRequest(c, 'episode_id 必填')
  const [ep] = await db.select().from(schema.episodes).where(eq(schema.episodes.id, Number(body.episode_id)))
  if (!ep) return badRequest(c, '剧集不存在')

  const stylePrompt = await getDramaStylePrompt(scene.dramaId)
  const finalPrompt = await ensureSceneFinalPrompt(scene, ep.id, false, { model: body.text_model, configId: body.text_config_id ?? undefined })
  // 回退拼接也要守住无人物约束：场景描述(prompt)可能含人物活动，直接拼会让人混进图里
  if (!finalPrompt) {
    logTaskProgress('SceneImage', 'fallback-scene-prompt', { sceneId: id, episodeId: ep.id })
  }
  const prompt = finalPrompt || [
    stylePrompt || '',
    scene.location,
    scene.time || '',
    scene.prompt || '高质量场景',
    scene.lighting || '电影感光影',
    '画面中没有任何人物，空场景，只有场景本身',
  ].filter(Boolean).join(', ')
  try {
    // 若为「（反打）」场景，自动查出同剧目原场景主图作为参考图以保持材质/光色/年代连续
    let refImages: string[] | undefined
    if (String(scene.location || '').endsWith('（反打）')) {
      const baseLoc = scene.location.replace(/（反打）$/, '').trim()
      const candidates = await db.select().from(schema.scenes)
        .where(and(eq(schema.scenes.dramaId, scene.dramaId), eq(schema.scenes.location, baseLoc)))
      const match = candidates.find(r => !r.deletedAt && (r.time || '') === (scene.time || '') && r.imageUrl)
        || candidates.find(r => !r.deletedAt && r.imageUrl)
      if (match?.imageUrl) refImages = [match.imageUrl]
    }
    logTaskStart('SceneImage', 'generate', { sceneId: id, episodeId: ep.id, dramaId: scene.dramaId, location: scene.location, hasReverseRef: !!refImages?.length })
    await db.update(schema.scenes).set({ status: 'processing', updatedAt: now() }).where(eq(schema.scenes.id, id))
    const genId = await generateImage({ sceneId: id, dramaId: scene.dramaId, prompt, model: body.model, referenceImages: refImages, configId: body.config_id ?? ep.imageConfigId ?? undefined })
    logTaskSuccess('SceneImage', 'generate', { sceneId: id, generationId: genId })
    return success(c, { image_generation_id: genId })
  } catch (err: any) {
    logTaskError('SceneImage', 'generate', { sceneId: id, error: err.message })
    await db.update(schema.scenes).set({ status: 'failed', updatedAt: now() }).where(eq(schema.scenes.id, id))
    return badRequest(c, err.message)
  }
})

// POST /scenes/:id/generate-prompt — 独立生成/重新生成固定视角最终提示词（不生图）
app.post('/:id/generate-prompt', async (c) => {
  const id = Number(c.req.param('id'))
  const body = await c.req.json()
  const [scene] = await db.select().from(schema.scenes).where(eq(schema.scenes.id, id))
  if (!scene) return badRequest(c, '场景不存在')
  if (!body.episode_id) return badRequest(c, 'episode_id 必填')

  const [ep] = await db.select().from(schema.episodes).where(eq(schema.episodes.id, Number(body.episode_id)))
  if (!ep) return badRequest(c, '剧集不存在')

  logTaskStart('FinalPrompt', 'scene-generate', { sceneId: id, episodeId: ep.id, force: !!body.force })
  const finalPrompt = await ensureSceneFinalPrompt(scene, ep.id, !!body.force, { model: body.text_model, configId: body.text_config_id ?? undefined })
  if (!finalPrompt) {
    logTaskError('FinalPrompt', 'scene-generate', { sceneId: id, error: 'agent returned empty prompt' })
    return badRequest(c, '最终提示词生成失败，请重试')
  }
  logTaskSuccess('FinalPrompt', 'scene-generate', { sceneId: id })
  return success(c, { final_prompt: finalPrompt })
})

// POST /scenes/:id/create-reverse-angle — 基于原场景创建 180° 严格反向空镜场景
app.post('/:id/create-reverse-angle', async (c) => {
  const id = Number(c.req.param('id'))
  const body = await c.req.json().catch(() => ({}))
  const [src] = await db.select().from(schema.scenes).where(eq(schema.scenes.id, id))
  if (!src) return badRequest(c, '场景不存在')

  const baseLoc = src.location.replace(/（反打）$/, '').trim()
  const revLoc = `${baseLoc}（反打）`
  const episodeId = body?.episode_id ? Number(body.episode_id) : src.episodeId

  // Prevent duplicates for same drama + reverse location + time
  const existingRows = await db.select().from(schema.scenes)
    .where(and(eq(schema.scenes.dramaId, src.dramaId), eq(schema.scenes.location, revLoc)))
  const existingActive = existingRows.find(r => !r.deletedAt && (r.time || '') === (src.time || ''))
  if (existingActive) {
    if (episodeId) {
      const link = await db.select().from(schema.episodeScenes)
        .where(and(eq(schema.episodeScenes.episodeId, episodeId), eq(schema.episodeScenes.sceneId, existingActive.id)))
      if (!link.length) {
        await db.insert(schema.episodeScenes).values({ episodeId, sceneId: existingActive.id, createdAt: now() })
      }
    }
    return success(c, { scene: existingActive, reused: true })
  }

  const ts = now()
  const revPrompt = [
    `以「${baseLoc}」为同一真实空间、同一时刻（${src.time || '同时段'}）的严格 180 度反向空镜视角（摄影机原地掉头拍摄，绝非水平镜像，绝不复刻原图构图）。`,
    `大结构左右严格互换：原图左侧的墙面/门窗/通道移至画面右侧，原图右侧移至画面左侧，延续完全一致的地面、墙面材质与年代质感。`,
    `严禁复现原图中已经退到摄影机背后的核心陈设与标志性主桌/柜台构图；镜头正前方延伸出同一空间的反向端全新合理布设（严格契合本剧时代与美术风格的反向空间延伸，如入口、门廊、路径、围墙、远景地貌或窗洞）。`,
    `光线与色温完全延续原场景（${src.lighting || '自然延续原主光'}），但主光方向随摄影机掉头做真实物理反转，阴影方向同步反转。`,
    '画面中没有任何人物，无人影，空场景，固定平视广角，无文字水印，无黑边。',
  ].join('')

  const res = await db.insert(schema.scenes).values({
    dramaId: src.dramaId,
    episodeId: episodeId || null,
    location: revLoc,
    time: src.time || '',
    prompt: revPrompt,
    lighting: src.lighting || '',
    finalPrompt: revPrompt,
    createdAt: ts,
    updatedAt: ts,
  })
  const revId = getInsertId(res)
  if (episodeId) {
    await db.insert(schema.episodeScenes).values({ episodeId, sceneId: revId, createdAt: ts })
  }
  const [createdScene] = await db.select().from(schema.scenes).where(eq(schema.scenes.id, revId))

  let imageGenerationId: number | undefined
  if (body?.auto_generate && episodeId) {
    const stylePrompt = await getDramaStylePrompt(src.dramaId)
    const fullPrompt = [stylePrompt || '', revPrompt].filter(Boolean).join('，')
    imageGenerationId = await generateImage({
      sceneId: revId,
      dramaId: src.dramaId,
      prompt: fullPrompt,
      model: body.model,
      size: '1920x1080',
      referenceImages: src.imageUrl ? [src.imageUrl] : undefined,
      configId: body.config_id ?? undefined,
    })
  }
  logTaskSuccess('SceneAPI', 'create-reverse-angle', { sourceSceneId: id, reverseSceneId: revId, autoGenerate: !!body?.auto_generate })
  return created(c, { scene: createdScene, reused: false, image_generation_id: imageGenerationId })
})

// DELETE /scenes/:id — 软删除（保留历史生成记录）
app.delete('/:id', async (c) => {
  const id = Number(c.req.param('id'))
  await db.update(schema.scenes).set({ deletedAt: now(), updatedAt: now() }).where(eq(schema.scenes.id, id))
  return success(c)
})

export default app
