import path from 'node:path'
import { pathToFileURL } from 'node:url'

/** 本地路径 -> import() 可用的 file URL */
export function toFileUrl(filePath: string): string {
  return pathToFileURL(path.resolve(filePath)).href
}
