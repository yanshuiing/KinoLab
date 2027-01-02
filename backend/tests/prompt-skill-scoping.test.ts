import { test } from 'node:test'
import assert from 'node:assert/strict'

process.env.SQLITE_PATH = ':memory:'
process.env.MYSQL_AUTO_IMPORT = 'false'

const { loadAgentSkills } = await import('../src/agents/skills.ts')
const { db, schema } = await import('../src/db/index.ts')
const { default: scenesRoute } = await import('../src/routes/scenes.ts')
const { Hono } = await import('hono')

test('loadAgentSkills scopes prompt_generator skills by promptKind and cuts token load', async () => {
  const full = await loadAgentSkills('prompt_generator', 'zh')
  const charOnly = await loadAgentSkills('prompt_generator', 'zh', 'character')
  const sceneOnly = await loadAgentSkills('prompt_generator', 'zh', 'scene')
  const propOnly = await loadAgentSkills('prompt_generator', 'zh', 'prop')
  const videoOnly = await loadAgentSkills('prompt_generator', 'zh', 'video')

  assert.ok(charOnly.includes('character-prompt') && charOnly.includes('character-asset-cards'))
  assert.ok(!charOnly.includes('## Skill: prompt-generator/video-prompt'))
  assert.ok(!charOnly.includes('## Skill: prompt-generator/scene-prompt'))
  assert.ok(!charOnly.includes('## Skill: prompt-generator/prop-prompt'))

  assert.ok(sceneOnly.includes('scene-prompt') && sceneOnly.includes('scene-reverse-angle'))
  assert.ok(!sceneOnly.includes('## Skill: prompt-generator/character-prompt'))
  assert.ok(!sceneOnly.includes('## Skill: prompt-generator/video-prompt'))

  assert.ok(propOnly.includes('prop-prompt'))
  assert.ok(!propOnly.includes('## Skill: prompt-generator/character-prompt'))
  assert.ok(!propOnly.includes('## Skill: prompt-generator/video-prompt'))

  assert.ok(videoOnly.includes('video-prompt') && videoOnly.includes('video-prompt-audit'))
  assert.ok(!videoOnly.includes('## Skill: prompt-generator/character-prompt'))
  assert.ok(!videoOnly.includes('## Skill: prompt-generator/scene-prompt'))

  assert.ok(charOnly.length < full.length * 0.5, `character scope should cut >50%: ${charOnly.length}/${full.length}`)
  assert.ok(sceneOnly.length < full.length * 0.5, `scene scope should cut >50%: ${sceneOnly.length}/${full.length}`)
  assert.ok(propOnly.length < full.length * 0.25, `prop scope should cut >75%: ${propOnly.length}/${full.length}`)
  assert.ok(videoOnly.length < full.length * 0.6, `video scope should cut >40%: ${videoOnly.length}/${full.length}`)
  console.log(`Skill lengths -> full=${full.length} char=${charOnly.length} scene=${sceneOnly.length} prop=${propOnly.length} video=${videoOnly.length}`)
})

test('POST /scenes/:id/create-reverse-angle creates linked 180-degree sibling and deduplicates', async () => {
  const app = new Hono()
  app.route('/api/v1/scenes', scenesRoute)
  const now = new Date().toISOString()
  const [drama] = await db.insert(schema.dramas).values({ title: '反打测试', createdAt: now, updatedAt: now }).returning()
  const [ep] = await db.insert(schema.episodes).values({ dramaId: drama.id, episodeNumber: 1, title: 'EP', createdAt: now, updatedAt: now }).returning()
  const [src] = await db.insert(schema.scenes).values({
    dramaId: drama.id,
    episodeId: ep.id,
    location: '寻呼台值班室',
    time: '夜晚',
    prompt: '木桌、台灯、门帘',
    lighting: '昏黄台灯与冷蓝窗光',
    imageUrl: 'static/images/orig-room.webp',
    createdAt: now,
    updatedAt: now,
  }).returning()

  const r1 = await app.request(`/api/v1/scenes/${src.id}/create-reverse-angle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ episode_id: ep.id }),
  })
  assert.equal(r1.status, 201)
  const b1 = await r1.json() as any
  assert.equal(b1.data.reused, false)
  assert.equal(b1.data.scene.location, '寻呼台值班室（反打）')
  assert.match(b1.data.scene.finalPrompt, /180 度反向空镜/)

  // Calling again deduplicates cleanly
  const r2 = await app.request(`/api/v1/scenes/${src.id}/create-reverse-angle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ episode_id: ep.id }),
  })
  assert.equal(r2.status, 200)
  const b2 = await r2.json() as any
  assert.equal(b2.data.reused, true)
  assert.equal(b2.data.scene.id, b1.data.scene.id)
})

test('DEFAULT_PROMPTS and workspace prompts align with current fast-pacing and flexible-segment rules', async () => {
  const fs = await import('node:fs/promises')
  const path = await import('node:path')
  const { DEFAULT_PROMPTS } = await import('../src/agents/index.ts')
  const sbMd = await fs.readFile(path.resolve('workspace/prompts/storyboard_breaker.md'), 'utf8')
  const pgMd = await fs.readFile(path.resolve('workspace/prompts/prompt_generator.md'), 'utf8')

  for (const content of [DEFAULT_PROMPTS.storyboard_breaker.instructions, DEFAULT_PROMPTS.prompt_generator.instructions, sbMd, pgMd]) {
    assert.doesNotMatch(content, /按 3 秒为一段|1-2 个连续 3 秒段/)
    assert.doesNotMatch(content, /爆点段.*节奏放慢/)
  }
  assert.match(sbMd, /6-12 秒/)
})
