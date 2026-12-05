import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { captureVideoFrame, filesFromDrop, filesFromInput } from '../lib/files'
import { Camera, FolderOpen, Upload, X } from 'lucide-react'

// ---------------------------------------------------------------- toasts --

const ToastContext = createContext(() => {})
export const useToast = () => useContext(ToastContext)

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const push = useCallback((message, kind = 'info') => {
    const id = Math.random()
    setToasts((t) => [...t, { id, message, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500)
  }, [])
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>{t.message}</div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

// ----------------------------------------------------------------- modal --

const modalStack = []

export function Modal({ title, onClose, children, wide }) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    // Escape closes only the topmost modal when modals are nested.
    const token = {}
    modalStack.push(token)
    const onKey = (e) => e.key === 'Escape' && modalStack.at(-1) === token && closeRef.current()
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      modalStack.splice(modalStack.indexOf(token), 1)
    }
  }, [])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-label={title}>
        <header className="modal-header">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  )
}

// -------------------------------------------------------------- dropzone --

/** Click-to-browse / drag-and-drop area. Calls onFiles([{file, path}]).
 *  With `folders`, a second button lets the user pick whole directories. */
export function Dropzone({ onFiles, multiple = true, folders = false, children, compact }) {
  const [over, setOver] = useState(false)
  const fileInput = useRef(null)
  const dirInput = useRef(null)

  const onDrop = async (e) => {
    e.preventDefault()
    setOver(false)
    const files = await filesFromDrop(e.dataTransfer)
    if (files.length) onFiles(multiple ? files : files.slice(0, 1))
  }
  const onPick = (e) => {
    const files = filesFromInput(e.target.files)
    if (files.length) onFiles(files)
    e.target.value = ''
  }

  return (
    <div
      className={`dropzone ${over ? 'over' : ''} ${compact ? 'compact' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      onClick={() => fileInput.current.click()}
    >
      <input ref={fileInput} type="file" accept="image/*" multiple={multiple} hidden onChange={onPick} />
      {folders && (
        <input ref={dirInput} type="file" webkitdirectory="" directory="" multiple hidden onChange={onPick} />
      )}
      <Upload size={28} strokeWidth={1.5} />
      <div>{children || (multiple ? 'Drop photos here or click to browse' : 'Drop a photo here or click to browse')}</div>
      {folders && (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={(e) => { e.stopPropagation(); dirInput.current.click() }}
        >
          <FolderOpen size={14} /> Choose folder…
        </button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- camera --

export function useCamera() {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const [active, setActive] = useState(false)
  const [error, setError] = useState(null)

  const start = useCallback(async () => {
    setError(null)
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera needs a secure context: open the app via http://localhost or HTTPS.')
      return false
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: false,
      })
      streamRef.current = stream
      videoRef.current.srcObject = stream
      await videoRef.current.play()
      setActive(true)
      return true
    } catch (e) {
      setError(e.name === 'NotAllowedError' ? 'Camera permission was denied.' : `Camera error: ${e.message}`)
      return false
    }
  }, [])

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setActive(false)
  }, [])

  useEffect(() => stop, [stop])
  return { videoRef, active, error, start, stop }
}

/** Inline webcam with a shutter button, used for enrolling faces. */
export function CameraCapture({ onCapture, onClose }) {
  const { videoRef, active, error, start, stop } = useCamera()
  const [flash, setFlash] = useState(false)

  useEffect(() => { start() }, [start])

  const shoot = async () => {
    const file = await captureVideoFrame(videoRef.current)
    setFlash(true)
    setTimeout(() => setFlash(false), 150)
    onCapture(file)
  }

  return (
    <div className="camera-capture">
      {error && <div className="alert alert-error">{error}</div>}
      <div className={`camera-frame ${flash ? 'flash' : ''}`}>
        <video ref={videoRef} playsInline muted className="mirror" />
      </div>
      <div className="row">
        <button type="button" className="btn btn-primary" disabled={!active} onClick={shoot}>
          <Camera size={16} /> Capture
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => { stop(); onClose() }}>
          Done
        </button>
        <span className="muted small">Take a few shots from slightly different angles.</span>
      </div>
    </div>
  )
}

// ------------------------------------------------------------ thumbnails --

/** Preview grid of local File objects with a remove button. */
export function FileThumbs({ files, onRemove, status = {} }) {
  const [urls, setUrls] = useState([])
  useEffect(() => {
    const u = files.map((f) => URL.createObjectURL(f))
    setUrls(u)
    return () => u.forEach(URL.revokeObjectURL)
  }, [files])

  if (!files.length) return null
  return (
    <div className="thumbs">
      {files.map((f, i) => (
        <div key={i} className={`thumb ${status[i] ? `thumb-${status[i].kind}` : ''}`} title={status[i]?.text || f.name}>
          {urls[i] && <img src={urls[i]} alt={f.name} />}
          {status[i] && <div className="thumb-status">{status[i].text}</div>}
          {onRemove && (
            <button type="button" className="thumb-remove" onClick={() => onRemove(i)} aria-label="Remove"><X size={14} /></button>
          )}
        </div>
      ))}
    </div>
  )
}
