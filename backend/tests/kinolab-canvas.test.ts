import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildGraphFromDrama,
  sanitizeEdges,
  sanitizeNodes,
  sanitizeViewport,
  syncDramaIntoGraph,
  type DramaSnapshotForCanvas,
} from '../src/routes/canvases.js'

const sampleDrama: DramaSnapshotForCanvas = {
  drama: { id: 7, title: '雨夜修表铺', description: '都市悬疑短剧', style: 'anime', aspectRatio: '16:9' },
  episodes: [{ id: 11, episodeNumber: 1, title: '三点十七分', scriptContent: '林晚走进修表铺。', status: 'draft', duration: 45 }],
  characters: [{ id: 1, name: '陈默', role: '主角', appearance: '修表师', imageUrl: '/static/chenmo.png', voiceAudioUrl: '/static/chenmo.mp3' }],
  scenes: [{ id: 2, location: '修表铺', time: '雨夜', prompt: '老街修表铺暖黄灯', imageUrl: '/static/shop.png' }],
  props: [{ id: 3, name: '铜壳怀表', type: '道具', description: '刻着3:17' }],
  storyboards: [
    { id: 101, episodeId: 11, sceneId: 2, storyboardNumber: 1, title: '拉门', shotType: '中景', duration: 4, imagePrompt: '雨夜拉卷帘门' },
    { id: 102, episodeId: 11, sceneId: 2, storyboardNumber: 2, title: '怀表特写', shotType: '特写', duration: 3, imagePrompt: '铜壳怀表' },
  ],
  sbCharacters: [{ storyboardId: 101, characterId: 1 }],
  sbProps: [{ storyboardId: 102, propId: 3 }],
}

describe('KinoLab infinite canvas backend helpers', () => {
  it('sanitizes viewport and drops non-finite or dangling coordinates/edges', () => {
    const vp = sanitizeViewport({ x: Number.NaN, y: 999999, k: 10 })
    assert.deepEqual(vp, { x: 80, y: 100000, k: 3 })

    const nodes = sanitizeNodes([
      { id: 'n1', type: 'text', title: 'A', x: 10.4, y: 20.6, width: 200, height: 100 },
      { id: 'n1', type: 'text', title: 'dup', x: 0, y: 0, width: 100, height: 100 },
      { id: 'n2', type: 'storyboard', title: 'B', x: 400, y: 20, width: 300, height: 220 },
    ])
    assert.equal(nodes.length, 2)
    assert.equal(nodes[0].x, 10)
    assert.equal(nodes[0].y, 21)

    const edges = sanitizeEdges([
      { id: 'e1', source: 'n1', target: 'n2', kind: 'prompt' },
      { id: 'e2', source: 'n1', target: 'n1', kind: 'sequence' },
      { id: 'e3', source: 'n1', target: 'missing', kind: 'reference' },
    ], new Set(nodes.map(n => n.id)))
    assert.equal(edges.length, 1)
    assert.equal(edges[0].id, 'e1')
  })

  it('builds a left-to-right connected cinema workflow from drama snapshot', () => {
    const graph = buildGraphFromDrama(sampleDrama, 11)
    const types = new Set(graph.nodes.map(n => n.type))
    assert.ok(types.has('group'))
    assert.ok(types.has('script'))
    assert.ok(types.has('character'))
    assert.ok(types.has('scene'))
    assert.ok(types.has('prop'))
    assert.ok(types.has('storyboard'))
    assert.ok(types.has('video'))

    // Left-to-right column progression
    const scriptNode = graph.nodes.find(n => n.type === 'script')!
    const charNode = graph.nodes.find(n => n.type === 'character')!
    const sb1 = graph.nodes.find(n => n.entityKey === 'sb:101')!
    const out = graph.nodes.find(n => n.type === 'video')!
    assert.ok(scriptNode.x < charNode.x && charNode.x < sb1.x && sb1.x < out.x)

    // Character & scene reference links + shot sequence link
    assert.ok(graph.edges.some(e => e.source === charNode.id && e.target === sb1.id && e.kind === 'reference'))
    assert.ok(graph.edges.some(e => e.source === 'sb-101' && e.target === 'sb-102' && e.kind === 'sequence'))
    assert.ok(graph.edges.some(e => e.source === 'sb-102' && e.target === out.id && e.kind === 'sequence'))
  })

  it('syncs updated drama entities while preserving user node positions', () => {
    const initial = buildGraphFromDrama(sampleDrama, 11)
    const movedNodes = initial.nodes.map(n => n.entityKey === 'char:1' ? { ...n, x: 555, y: 777 } : n)
    const nextSnap: DramaSnapshotForCanvas = {
      ...sampleDrama,
      characters: [
        { ...sampleDrama.characters[0], name: '陈默（更新）' },
        { id: 9, name: '林晚', role: '女主' },
      ],
    }
    const merged = syncDramaIntoGraph(movedNodes, initial.edges, nextSnap, 11)
    const chenmo = merged.nodes.find(n => n.entityKey === 'char:1')!
    const linwan = merged.nodes.find(n => n.entityKey === 'char:9')
    assert.equal(chenmo.x, 555)
    assert.equal(chenmo.y, 777)
    assert.equal(chenmo.title, '陈默（更新）')
    assert.ok(linwan)
    assert.equal(merged.addedNodes, 1)
  })
})
