import { buildBackup, type Backup, type PhotoFile } from '../domain/backup'
import type { HouseholdData } from '../domain/types'
import { blobToBase64 } from '../ui/photos'
import { downloadPhoto } from './api'
import { supabase } from './supabase'

/** The complete, restorable backup, with every photograph embedded. */
export async function buildFullBackup(data: HouseholdData): Promise<Backup> {
  const files = new Map<string, PhotoFile>()
  for (const photo of data.photos) {
    const blob = await downloadPhoto(supabase, photo.storage_path)
    files.set(photo.id, { mimeType: blob.type || 'image/jpeg', dataBase64: await blobToBase64(blob) })
  }
  return buildBackup(data, files)
}

export function fileStem(data: HouseholdData): string {
  const name = data.household.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'household'
  return `${name}-${new Date().toISOString().slice(0, 10)}`
}
