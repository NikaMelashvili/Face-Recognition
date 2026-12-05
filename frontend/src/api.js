async function request(url, options = {}) {
  const res = await fetch(url, options)
  let body = null
  try {
    body = await res.json()
  } catch {
    /* non-JSON response */
  }
  if (!res.ok) {
    const err = new Error(body?.error || body?.message || `Request failed (${res.status})`)
    err.status = res.status
    err.body = body
    throw err
  }
  return body
}

export const faceImageUrl = (id, size) =>
  `/api/faces/${id}/image${size ? `?size=${size}` : ''}`

export const api = {
  people: () => request('/api/people'),

  addPerson(name, files, { append = false } = {}) {
    const form = new FormData()
    form.append('name', name)
    form.append('append', String(append))
    for (const f of files) form.append('images', f, f.name || 'capture.jpg')
    return request('/api/people', { method: 'POST', body: form })
  },

  renamePerson: (name, newName) =>
    request(`/api/people/${encodeURIComponent(name)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newName }),
    }),

  deletePerson: (name) =>
    request(`/api/people/${encodeURIComponent(name)}`, { method: 'DELETE' }),

  deleteFace: (id) => request(`/api/faces/${id}`, { method: 'DELETE' }),

  recognize(file, { hands = true } = {}) {
    const form = new FormData()
    form.append('image', file)
    form.append('hands', String(hands))
    return request('/api/recognize', { method: 'POST', body: form })
  },
}

export const liveSocketUrl = () =>
  `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/live`
