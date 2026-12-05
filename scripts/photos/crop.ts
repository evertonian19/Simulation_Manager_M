import { mkdirSync } from 'node:fs'
import sharp from 'sharp'
import smartcrop from 'smartcrop-sharp'
import { isAllowedImage } from './types'

export const AVATAR = 320

/** Writes a face/skin-aware square avatar and a size-limited original. Throws if the buffer is not a decodable image. */
export async function saveAvatar(buf: Buffer, ign: string, dir = 'public/photos'): Promise<{ avatar: string; original: string }> {
  if (!isAllowedImage(buf)) throw new Error('unsupported image type')
  const key = ign.toLowerCase()
  mkdirSync(`${dir}/original`, { recursive: true })
  const upright = await sharp(buf).rotate().toBuffer() // apply EXIF orientation first
  const meta = await sharp(upright).metadata()
  if (!meta.width || !meta.height) throw new Error('undecodable image')

  const { topCrop } = await smartcrop.crop(upright, { width: AVATAR, height: AVATAR })
  const avatar = `${dir}/${key}.jpg`
  const original = `${dir}/original/${key}.jpg`
  await sharp(upright).extract({ left: topCrop.x, top: topCrop.y, width: topCrop.width, height: topCrop.height }).resize(AVATAR, AVATAR).jpeg({ quality: 88 }).toFile(avatar)
  await sharp(upright).resize({ width: 900, height: 900, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toFile(original)
  return { avatar, original }
}
