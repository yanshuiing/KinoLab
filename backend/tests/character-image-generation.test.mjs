import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

test('character image generation uses 16:9 asset size', () => {
  const source = read('src/routes/characters.ts')

  assert.match(source, /CHARACTER_IMAGE_SIZE = '1920x1080'/)
  assert.match(source, /左侧为正脸特写，右侧并列展示正面、90度侧面、背面三张等高全身视图/)
  assert.match(source, /中性A字站姿，三张全身视图等高并排、头顶脚底对齐/)
  assert.match(source, /size: CHARACTER_IMAGE_SIZE/)
})
