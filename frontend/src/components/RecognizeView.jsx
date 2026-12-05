import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { isImage } from '../lib/files'
import { drawDetections } from '../lib/overlay'
import AddPersonModal from './AddPersonModal'
import { Dropzone } from './common'
import { UserPlus } from 'lucide-react'

/** Upload (or paste) a photo and see who is in it. */
export default function RecognizeView({ onPeopleChanged }) {
  const [file, setFile] = useState(null)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [hands, setHands] = useState(true)
  const [enrollFile, setEnrollFile] = useState(null)
  const canvasRef = useRef(null)

  const run = async (f, withHands = hands) => {
    setFile(f)
    setResult(null)
    setError(null)
    setBusy(true)
    try {
      setResult(await api.recognize(f, { hands: withHands }))
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  // Ctrl/Cmd+V an image from the clipboard.
  useEffect(() => {
    const onPaste = (e) => {
      const item = [...(e.clipboardData?.files || [])].find(isImage)
      if (item) run(item)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  })

  // Draw the photo plus detections. The backend may have downscaled the
  // image, so the canvas uses the backend's dimensions.
  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const canvas = canvasRef.current
      if (!canvas) return
      const w = result?.width || img.naturalWidth
      const h = result?.height || img.naturalHeight
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0, w, h)
      drawDetections(ctx, result, { width: w, height: h })
    }
    img.src = url
    return () => URL.revokeObjectURL(url)
  }, [file, result])

  const cropFace = (box) =>
    new Promise((resolve) => {
      const src = canvasRef.current
      // Re-draw from the original file so the crop doesn't include the overlay.
      const img = new Image()
      const url = URL.createObjectURL(file)
      img.onload = () => {
        const sx = img.naturalWidth / src.width
        const sy = img.naturalHeight / src.height
        const pad = 0.6
        const bw = box.right - box.left
        const bh = box.bottom - box.top
        const x = Math.max(0, (box.left - bw * pad) * sx)
        const y = Math.max(0, (box.top - bh * pad) * sy)
        const w = Math.min(img.naturalWidth - x, bw * (1 + 2 * pad) * sx)
        const h = Math.min(img.naturalHeight - y, bh * (1 + 2 * pad) * sy)
        const c = document.createElement('canvas')
        c.width = w
        c.height = h
        c.getContext('2d').drawImage(img, x, y, w, h, 0, 0, w, h)
        URL.revokeObjectURL(url)
        c.toBlob((b) => resolve(new File([b], `face-${Date.now()}.jpg`, { type: 'image/jpeg' })), 'image/jpeg', 0.92)
      }
      img.src = url
    })

  return (
    <section className="stack">
      <div className="toolbar">
        <div>
          <h1>Recognize a photo</h1>
          <p className="muted">Upload, drop or paste (⌘/Ctrl+V) a photo to find out who is in it.</p>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={hands}
            onChange={(e) => { setHands(e.target.checked); if (file) run(file, e.target.checked) }}
          />
          Detect hands
        </label>
      </div>

      <Dropzone multiple={false} onFiles={([f]) => run(f.file)} compact={!!file} />

      {error && <div className="alert alert-error">{error}</div>}

      {file && (
        <div className="recognize-layout">
          <div className="image-wrap">
            <canvas ref={canvasRef} />
            {busy && <div className="image-busy">Analyzing…</div>}
          </div>
          <div className="panel stack">
            <h3>Results</h3>
            {busy && <p className="muted small">Working…</p>}
            {result && (
              <>
                <p className="small">
                  {result.faces.length} face{result.faces.length === 1 ? '' : 's'}
                  {hands && ` · ${result.hands.length} hand${result.hands.length === 1 ? '' : 's'}`}
                </p>
                <ul className="detected">
                  {result.faces.map((f, i) => (
                    <li key={i} className={f.name === 'Unknown' ? 'unknown' : 'known'}>
                      <span>{f.name}</span>
                      {f.name !== 'Unknown' && f.distance != null && (
                        <span className="muted small"> {Math.round((1 - f.distance) * 100)}% match</span>
                      )}
                      {f.name === 'Unknown' && (
                        <button className="btn btn-sm btn-ghost" onClick={async () => setEnrollFile(await cropFace(f.box))}>
                          <UserPlus size={14} /> Add as person
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      )}

      {enrollFile && (
        <AddPersonModal
          initialFiles={[enrollFile]}
          onClose={() => setEnrollFile(null)}
          onSaved={() => { onPeopleChanged(); run(file) }}
        />
      )}
    </section>
  )
}
