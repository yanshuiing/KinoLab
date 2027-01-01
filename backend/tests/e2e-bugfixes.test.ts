import assert from "node:assert/strict"
import { test } from "node:test"
import fs from "node:fs"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..", "..")

test("unknown /api/* routes return JSON 404 before SPA index.html fallback", () => {
  const indexSrc = fs.readFileSync(path.join(root, "backend/src/index.ts"), "utf8")
  const apiRouteIdx = indexSrc.indexOf("app.route('/api/v1', api)")
  const apiCatchIdx = indexSrc.indexOf("app.all('/api/*'")
  const spaFallbackIdx = indexSrc.indexOf("app.get('*', serveStatic")
  assert.ok(apiRouteIdx > 0, "expected /api/v1 mount")
  assert.ok(apiCatchIdx > apiRouteIdx, "expected /api/* 404 guard after /api/v1 mount")
  assert.ok(spaFallbackIdx > apiCatchIdx, "expected /api/* 404 guard before SPA fallback")
  assert.match(indexSrc.slice(apiCatchIdx, spaFallbackIdx), /notFound\(/)
})

test("handleVideoComplete writes status completed alongside videoUrl", () => {
  const genSrc = fs.readFileSync(path.join(root, "backend/src/services/generation.ts"), "utf8")
  const match = genSrc.match(/tx\.update\(schema\.storyboards\)[\s\S]{0,220}videoUrl:\s*localPath[\s\S]{0,260}\.run\(\)/)
  assert.ok(match, "expected storyboard videoUrl writeback transaction")
  assert.match(match[0], /status:\s*'completed'/, "expected status completed in storyboard video writeback")
})

test("agent stream and chat surface warning when zero tool calls occur", () => {
  const agentSrc = fs.readFileSync(path.join(root, "backend/src/routes/agent.ts"), "utf8")
  assert.match(agentSrc, /function buildNoToolCallsMeta/)
  assert.match(agentSrc, /toolCallsEmpty:\s*true/)
  const spreads = agentSrc.match(/\.\.\.noToolMeta/g) || []
  assert.equal(spreads.length, 2, "expected ...noToolMeta in both /stream and /chat responses")

  const useAgentSrc = fs.readFileSync(path.join(root, "frontend/app/composables/useAgent.ts"), "utf8")
  assert.match(useAgentSrc, /parsed\?\.warning/)
  assert.match(useAgentSrc, /toast\.warning\(warning/)
})

test("image completion marks stage completed alongside status", () => {
  const genSrc = fs.readFileSync(path.join(root, "backend/src/services/generation.ts"), "utf8")
  const matches = genSrc.match(/status:\s*'completed',\s*stage:\s*'completed',\s*completedAt:\s*now\(\)/g) || []
  assert.equal(matches.length, 2, "expected stage completed in both URL and base64 image completion handlers")
})

test("reverse-angle scene prompt template is genre-neutral", () => {
  const scenesSrc = fs.readFileSync(path.join(root, "backend/src/routes/scenes.ts"), "utf8")
  assert.doesNotMatch(scenesSrc, /文件柜|安全出口/, "reverse-angle prompt should not leak modern office items into period scenes")
})

test("POST /storyboards persists video_prompt and shot metadata on create", () => {
  const sbSrc = fs.readFileSync(path.join(root, "backend/src/routes/storyboards.ts"), "utf8")
  const postIdx = sbSrc.indexOf("app.post('/'")
  const putIdx = sbSrc.indexOf("app.put('/:id'")
  const postBlock = sbSrc.slice(postIdx, putIdx)
  for (const field of ["videoPrompt: body.video_prompt", "imagePrompt: body.image_prompt", "shotType: body.shot_type", "location: body.location"]) {
    assert.ok(postBlock.includes(field), "expected POST /storyboards to persist " + field)
  }
})

test("POST /tasks rejects empty video prompt synchronously with 400", () => {
  const tasksSrc = fs.readFileSync(path.join(root, "backend/src/routes/tasks.ts"), "utf8")
  assert.match(tasksSrc, /type === 'video' && !String\(body\.prompt \|\| ''\)\.trim\(\)/)
})

test("POST /episodes persists content and script_content on create", () => {
  const epSrc = fs.readFileSync(path.join(root, "backend/src/routes/episodes.ts"), "utf8")
  const postIdx = epSrc.indexOf("app.post('/'")
  const putIdx = epSrc.indexOf("app.put('/:id'")
  const postBlock = epSrc.slice(postIdx, putIdx)
  assert.ok(postBlock.includes("content: typeof body.content === 'string'"), "expected content persisted on create")
  assert.ok(postBlock.includes("scriptContent: typeof body.script_content === 'string'"), "expected scriptContent persisted on create")
})
