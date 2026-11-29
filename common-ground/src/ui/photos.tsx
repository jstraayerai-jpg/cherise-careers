import { useQuery } from '@tanstack/react-query'
import { downloadPhoto } from '../data/api'
import { supabase } from '../data/supabase'
import type { HousePhoto } from '../domain/types'
import { cx } from './kit'

// Photographs live in a private bucket. They are fetched with the signed-in
// person's own credentials and shown from memory; there is never a public URL.

export function usePhotoUrl(photo: HousePhoto | undefined): string | undefined {
  const query = useQuery({
    queryKey: ['photo', photo?.storage_path],
    queryFn: async () => URL.createObjectURL(await downloadPhoto(supabase, photo!.storage_path)),
    enabled: Boolean(photo),
    staleTime: Infinity,
    gcTime: Infinity,
  })
  return query.data
}

export function PhotoImage({ photo, className }: { photo: HousePhoto; className?: string }) {
  const url = usePhotoUrl(photo)
  const alt = photo.caption.trim() || 'Reference photograph'
  if (!url) return <div className={cx('animate-pulse bg-line', className)} role="img" aria-label={`${alt} (loading)`} />
  return <img src={url} alt={alt} className={cx('object-cover', className)} />
}

/**
 * Re-encodes a chosen photograph as a JPEG no larger than 1600px. Besides
 * keeping uploads small, redrawing the image drops its embedded metadata
 * (location, device, time), which has no business in a shared record.
 */
export async function preparePhoto(file: File, maxSize = 1600): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('This browser can’t prepare the photograph.')
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The photograph could not be prepared.'))), 'image/jpeg', 0.85)
  })
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}
