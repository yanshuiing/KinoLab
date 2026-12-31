import { test } from 'node:test'
import assert from 'node:assert/strict'

process.env.SQLITE_PATH = ':memory:'
process.env.MYSQL_AUTO_IMPORT = 'false'

const { db, schema } = await import('../src/db/index.ts')
const { storyboardTools } = await import('../src/agents/tools/storyboard-tools.ts')
const { RequestContext } = await import('@mastra/core/request-context')

test('read_storyboard_context with storyboard_id returns previous_storyboard and next_storyboard', async () => {
  const now = new Date().toISOString()
  const [drama] = await db.insert(schema.dramas).values({ title: '连戏测试', createdAt: now, updatedAt: now }).returning()
  const [ep] = await db.insert(schema.episodes).values({
    dramaId: drama.id,
    episodeNumber: 1,
    title: 'EP1',
    scriptContent: '## S01 | 内景 · 值班室 | 夜晚\n许知遥看纸条。林小满冲进来。',
    createdAt: now,
    updatedAt: now,
  }).returning()
  const [scene] = await db.insert(schema.scenes).values({
    dramaId: drama.id,
    location: '值班室',
    time: '夜晚',
    prompt: '复古值班室',
    createdAt: now,
    updatedAt: now,
  }).returning()
  const sbs = await db.insert(schema.storyboards).values([
    { episodeId: ep.id, sceneId: scene.id, storyboardNumber: 1, title: '接留言', description: '许知遥盯纸条凝住', duration: 9, createdAt: now, updatedAt: now },
    { episodeId: ep.id, sceneId: scene.id, storyboardNumber: 2, title: '冲进来', description: '林小满掀帘冲入', duration: 9, createdAt: now, updatedAt: now },
    { episodeId: ep.id, sceneId: scene.id, storyboardNumber: 3, title: '拨电话', description: '许知遥写完复核拨号', duration: 9, createdAt: now, updatedAt: now },
  ]).returning()

  const rc = new RequestContext()
  rc.set('episodeId', ep.id)
  rc.set('dramaId', drama.id)

  const res = await storyboardTools.readStoryboardContext.execute!({ storyboard_id: sbs[1].id }, { requestContext: rc }) as any
  assert.equal(res.existing_storyboards.length, 1)
  assert.equal(res.previous_storyboard?.shot_number, 1)
  assert.equal(res.previous_storyboard?.title, '接留言')
  assert.equal(res.next_storyboard?.shot_number, 3)
  assert.equal(res.next_storyboard?.title, '拨电话')
  assert.equal(res.script, undefined, 'single-shot read should still omit full script')

  const firstRes = await storyboardTools.readStoryboardContext.execute!({ storyboard_id: sbs[0].id }, { requestContext: rc }) as any
  assert.equal(firstRes.previous_storyboard, null)
  assert.equal(firstRes.next_storyboard?.shot_number, 2)
})
