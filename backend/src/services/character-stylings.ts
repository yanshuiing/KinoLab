import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { DATA_ROOT } from '../utils/paths.js'
/**
 * 角色造型卡（Character Styling Cards）聚合与一致性辅助服务
 *
 * 设计约定：
 * - `characters` 表承载角色的固定样貌（appearance）、共享音色（voice_audio_url）及「默认主造型」（styling / final_prompt / image_url）
 * - `character_stylings` 表承载该角色除默认主造型外的多套造型变体（如晚礼服、战损装、睡衣、古装、少年态等）
 * - 分镜绑定角色时 `storyboard_characters.styling_id = null` 代表默认主造型，非空代表选用指定造型卡
 * - 生成造型卡三视图时，若默认主造型已有图片（`characters.image_url`），自动作为参考图传入以锁死五官与体态一致性
 */
import { and, asc, inArray, isNull } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { toSnakeCase } from '../utils/transform.js'

type CharacterRow = typeof schema.characters.$inferSelect
type StylingRow = typeof schema.characterStylings.$inferSelect

export async function getStylingsByCharacterIds(characterIds: number[]): Promise<Map<number, StylingRow[]>> {
  const uniqueIds = [...new Set(characterIds.filter(id => Number.isInteger(id) && id > 0))]
  const map = new Map<number, StylingRow[]>()
  if (!uniqueIds.length) return map

  const rows = await db.select()
    .from(schema.characterStylings)
    .where(and(
      inArray(schema.characterStylings.characterId, uniqueIds),
      isNull(schema.characterStylings.deletedAt),
    ))
    .orderBy(asc(schema.characterStylings.sortOrder), asc(schema.characterStylings.id))

  for (const row of rows) {
    const list = map.get(row.characterId) || []
    list.push(row)
    map.set(row.characterId, list)
  }
  return map
}

export async function serializeCharactersWithStylings(chars: CharacterRow[]) {
  const stylingsMap = await getStylingsByCharacterIds(chars.map(c => c.id))
  return chars.map(char => ({
    ...toSnakeCase(char),
    stylings: (stylingsMap.get(char.id) || []).map(s => toSnakeCase(s)),
  }))
}

/**
 * 构建使用「默认主形象图」垫图锁脸时的三视图提示词增强指令
 * 当 hasReferencePortrait 为 true 时，明确指示生图模型锁定参考图中的五官、骨相、年龄感与体态，仅替换妆造。
 */
export function buildAnchoredStylingImagePrompt(basePrompt: string, hasReferencePortrait: boolean): string {
  const clean = (basePrompt || '').trim()
  if (!hasReferencePortrait || !clean) return clean
  const anchorDirective = 'Strictly preserve the exact same facial features, face structure, eye shape, age impression, and body proportions of the character from the reference turnaround sheet and face close-up; keep natural skin pores, stray hairs, and realistic fabric texture (avoid plastic skin, avoid copying a frozen tilt or smile from the reference); only replace hairstyle, clothing, makeup, and accessories with the new styling'
  return `${anchorDirective}, ${clean}`
}

/**
 * 双参考图锁脸预处理（借鉴 bo-anh-dien-anh-ai chuan-bi-mat 思路）：
 * 从角色默认主形象图自动生成两张轻量化参考图：
 *   1. full (<=1000px)：保留体型、整体比例与三视图构图约束
 *   2. face (<=800px)：裁剪左侧正脸特写区域（或竖图上半部人像），强化五官锁脸
 * 任意异常均优雅回退为原图单参考，不阻塞生图链路。
 */
export async function prepareDualFaceReferences(baseImageUrl: string): Promise<string[]> {
  const raw = (baseImageUrl || '').trim()
  if (!raw) return []
  const cleaned = raw.replace(/^\/+/, '')
  if (!cleaned.startsWith('static/')) return [raw]

  const absSrc = path.resolve(DATA_ROOT, cleaned)
  const dataRootResolved = path.resolve(DATA_ROOT)
  if (!absSrc.startsWith(dataRootResolved + path.sep) || !fs.existsSync(absSrc)) {
    return [raw]
  }

  try {
    const stat = fs.statSync(absSrc)
    const hash = crypto.createHash('sha1').update(`${cleaned}:${stat.size}:${stat.mtimeMs}`).digest('hex').slice(0, 14)
    const refsRelDir = 'static/images/refs'
    const refsAbsDir = path.join(DATA_ROOT, refsRelDir)
    fs.mkdirSync(refsAbsDir, { recursive: true })

    const fullRel = `${refsRelDir}/${hash}-full.jpg`
    const faceRel = `${refsRelDir}/${hash}-face.jpg`
    const fullAbs = path.join(DATA_ROOT, fullRel)
    const faceAbs = path.join(DATA_ROOT, faceRel)

    if (!fs.existsSync(fullAbs) || !fs.existsSync(faceAbs)) {
      const meta = await sharp(absSrc).metadata()
      const w = meta.width || 0
      const h = meta.height || 0
      if (w < 64 || h < 64) return [raw]

      await sharp(absSrc)
        .resize({ width: 1000, withoutEnlargement: true })
        .jpeg({ quality: 86 })
        .toFile(fullAbs)

      // KinoLab 角色主参考图为「左侧正脸特写 + 右侧三视图」横幅时取左侧 38% 上半部；其余竖图/方图取居中顶部人像
      const isTurnaroundSheet = w >= h * 1.25
      const crop = isTurnaroundSheet
        ? { left: 0, top: 0, width: Math.max(64, Math.round(w * 0.38)), height: Math.max(64, Math.round(h * 0.68)) }
        : { left: Math.max(0, Math.round(w * 0.15)), top: 0, width: Math.max(64, Math.round(w * 0.7)), height: Math.max(64, Math.round(h * 0.6)) }

      await sharp(absSrc)
        .extract(crop)
        .resize({ width: 800, withoutEnlargement: true })
        .jpeg({ quality: 88 })
        .toFile(faceAbs)
    }
    return [fullRel, faceRel]
  } catch {
    return [raw]
  }
}
