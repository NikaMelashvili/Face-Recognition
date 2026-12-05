const IMAGE_RE = /\.(jpe?g|png|webp|bmp|gif|tiff?)$/i

export const isImage = (file) => file.type.startsWith('image/') || IMAGE_RE.test(file.name)

/** Collect image files from a drop event, walking into dropped folders.
 *  Returns [{ file, path }] where path is the relative path ("Alice/1.jpg"). */
export async function filesFromDrop(dataTransfer) {
  const items = [...(dataTransfer.items || [])]
  const entries = items.map((i) => i.webkitGetAsEntry?.()).filter(Boolean)
  if (!entries.length) {
    return [...dataTransfer.files].filter(isImage).map((file) => ({ file, path: file.name }))
  }
  const out = []
  await Promise.all(entries.map((e) => walk(e, '', out)))
  return out.filter((f) => isImage(f.file))
}

async function walk(entry, prefix, out) {
  if (entry.isFile) {
    const file = await new Promise((res, rej) => entry.file(res, rej))
    out.push({ file, path: prefix + file.name })
  } else if (entry.isDirectory) {
    const reader = entry.createReader()
    // readEntries returns results in batches, call until empty.
    for (;;) {
      const batch = await new Promise((res, rej) => reader.readEntries(res, rej))
      if (!batch.length) break
      await Promise.all(batch.map((e) => walk(e, `${prefix}${entry.name}/`, out)))
    }
  }
}

export function filesFromInput(fileList) {
  return [...fileList]
    .filter(isImage)
    .map((file) => ({ file, path: file.webkitRelativePath || file.name }))
}

/** "people/Jane Doe/02.jpg" -> "Jane Doe";  "john_smith_3.png" -> "john smith" */
export function nameFromPath(path) {
  const parts = path.split('/').filter(Boolean)
  if (parts.length >= 2) return parts[parts.length - 2].trim()
  return parts[0]
    .replace(/\.[^.]+$/, '')
    .replace(/[\s_-]*\(?\d+\)?$/, '')
    .replace(/[_]+/g, ' ')
    .trim()
}

/** Grab the current video frame as a JPEG File (not mirrored). */
export function captureVideoFrame(video, name = `capture-${Date.now()}.jpg`) {
  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  canvas.getContext('2d').drawImage(video, 0, 0)
  return new Promise((resolve) =>
    canvas.toBlob((blob) => resolve(new File([blob], name, { type: 'image/jpeg' })), 'image/jpeg', 0.92),
  )
}
