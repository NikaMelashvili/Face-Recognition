import { useState } from 'react'
import { api } from '../api'
import { CameraCapture, Dropzone, FileThumbs, Modal, useToast } from './common'
import { Camera } from 'lucide-react'

/**
 * Add a new person, or add more photos to an existing one (existingName).
 * Photos can come from files, drag & drop, the webcam, or `initialFiles`
 * (e.g. a snapshot taken in the live view).
 */
export default function AddPersonModal({ existingName, initialFiles = [], onClose, onSaved }) {
  const toast = useToast()
  const [name, setName] = useState(existingName || '')
  const [appendTo, setAppendTo] = useState(existingName || null)
  const [files, setFiles] = useState(initialFiles)
  const [status, setStatus] = useState({})
  const [camera, setCamera] = useState(false)
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState(null)
  const [error, setError] = useState(null)

  const addFiles = (newFiles) => {
    setFiles((f) => [...f, ...newFiles])
    setStatus({})
  }
  const removeFile = (i) => {
    setFiles((f) => f.filter((_, j) => j !== i))
    setStatus({})
  }

  const submit = async (append = Boolean(appendTo)) => {
    const target = (appendTo || name).trim()
    if (!target) return setError('Enter a name')
    if (!files.length) return setError('Add at least one photo')
    setBusy(true)
    setError(null)
    setConflict(null)
    try {
      const res = await api.addPerson(target, files, { append })
      handleResult(res, target)
    } catch (e) {
      if (e.status === 409) setConflict(target)
      else if (e.body?.rejected) handleResult(e.body, target)
      else setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const handleResult = (res, target) => {
    if (res.added.length) {
      toast(`Saved ${res.added.length} photo${res.added.length > 1 ? 's' : ''} for ${target}`, 'success')
      res.added.filter((a) => a.warning).forEach((a) => toast(`${a.file}: ${a.warning}`, 'warn'))
      onSaved?.()
    }
    if (!res.rejected.length) return onClose()

    // Keep only the rejected photos so the user can see why and replace them.
    const remaining = res.rejected.map((r) => files[r.index])
    const st = {}
    res.rejected.forEach((r, i) => { st[i] = { kind: 'error', text: r.reason } })
    setFiles(remaining)
    setStatus(st)
    if (res.added.length) setAppendTo(target)
    setError(`${res.rejected.length} photo${res.rejected.length > 1 ? 's were' : ' was'} rejected. Remove ${res.rejected.length > 1 ? 'them' : 'it'} or try others.`)
  }

  return (
    <Modal title={appendTo ? `Add photos: ${appendTo}` : 'Add person'} onClose={onClose} wide>
      <form onSubmit={(e) => { e.preventDefault(); submit() }} className="stack">
        {!appendTo && (
          <label className="field">
            <span>Name</span>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Jane Doe" />
          </label>
        )}

        {camera ? (
          <CameraCapture onCapture={(f) => addFiles([f])} onClose={() => setCamera(false)} />
        ) : (
          <div className="row stretch">
            <Dropzone onFiles={(items) => addFiles(items.map((i) => i.file))} compact />
            <button type="button" className="camera-tile" onClick={() => setCamera(true)}>
              <Camera size={28} strokeWidth={1.5} />
              Use webcam
            </button>
          </div>
        )}

        <FileThumbs files={files} onRemove={removeFile} status={status} />

        <p className="muted small">
          Tip: several photos per person (different angles and lighting) make recognition more reliable.
          Each photo must show one clear face; with several faces, the largest is used.
        </p>

        {conflict && (
          <div className="alert alert-warn row">
            <span>"{conflict}" already exists.</span>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => { setAppendTo(conflict); submit(true) }}>
              Add these photos to {conflict}
            </button>
          </div>
        )}
        {error && <div className="alert alert-error">{error}</div>}

        <div className="row end">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !files.length}>
            {busy ? 'Saving…' : `Save ${files.length || ''} photo${files.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </form>
    </Modal>
  )
}
