import { useCallback, useEffect, useRef, useState } from 'react'
import { liveSocketUrl } from '../api'
import { captureVideoFrame } from '../lib/files'
import { drawDetections } from '../lib/overlay'
import AddPersonModal from './AddPersonModal'
import { useCamera } from './common'
import { Camera, Hand, Play, Square, VideoOff } from 'lucide-react'

const SEND_WIDTH = 640 // frames are downscaled to this before being sent
const JPEG_QUALITY = 0.7

/**
 * Webcam -> backend over a websocket -> overlay drawn in the browser.
 * One frame is in flight at a time, so the frame rate adapts to how fast
 * the server can process.
 */
export default function LiveView({ onPeopleChanged }) {
  const { videoRef, active, error, start, stop } = useCamera()
  const canvasRef = useRef(null)
  const wsRef = useRef(null)
  const runningRef = useRef(false)
  const resultRef = useRef(null)
  const rafRef = useRef(0)
  const sendCanvas = useRef(document.createElement('canvas'))
  const statsRef = useRef({ frames: 0, since: performance.now() })

  const [faceOn, setFaceOn] = useState(true)
  const [handsOn, setHandsOn] = useState(true)
  const [mirror, setMirror] = useState(true)
  const [conn, setConn] = useState('idle')
  const [stats, setStats] = useState({ fps: 0, ms: 0 })
  const [detected, setDetected] = useState({ faces: [], hands: 0 })
  const [enrollFile, setEnrollFile] = useState(null)

  const settingsRef = useRef({ face: faceOn, hands: handsOn })
  const mirrorRef = useRef(mirror)
  mirrorRef.current = mirror

  // Push setting changes to the server immediately.
  useEffect(() => {
    settingsRef.current = { face: faceOn, hands: handsOn }
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(settingsRef.current))
    }
  }, [faceOn, handsOn])

  const sendFrame = useCallback(() => {
    const ws = wsRef.current
    const video = videoRef.current
    if (!runningRef.current || !ws || ws.readyState !== WebSocket.OPEN) return
    if (!video?.videoWidth) {
      setTimeout(sendFrame, 100)
      return
    }
    const scale = Math.min(1, SEND_WIDTH / video.videoWidth)
    const c = sendCanvas.current
    c.width = Math.round(video.videoWidth * scale)
    c.height = Math.round(video.videoHeight * scale)
    c.getContext('2d').drawImage(video, 0, 0, c.width, c.height)
    c.toBlob(
      (blob) => {
        if (blob && ws.readyState === WebSocket.OPEN) ws.send(blob)
      },
      'image/jpeg',
      JPEG_QUALITY,
    )
  }, [videoRef])

  const connect = useCallback(() => {
    setConn('connecting')
    const ws = new WebSocket(liveSocketUrl())
    ws.binaryType = 'arraybuffer'
    wsRef.current = ws

    ws.onopen = () => {
      setConn('live')
      ws.send(JSON.stringify(settingsRef.current))
      sendFrame()
    }
    ws.onmessage = (e) => {
      const result = JSON.parse(e.data)
      if (!result.error) {
        resultRef.current = result
        const s = statsRef.current
        s.frames += 1
        const now = performance.now()
        if (now - s.since > 1000) {
          setStats({ fps: Math.round((s.frames * 1000) / (now - s.since)), ms: result.ms })
          setDetected({ faces: result.faces.map((f) => f.name), hands: result.hands.length })
          s.frames = 0
          s.since = now
        }
      }
      sendFrame()
    }
    ws.onclose = () => {
      if (wsRef.current !== ws) return
      wsRef.current = null
      if (runningRef.current) {
        setConn('reconnecting')
        setTimeout(() => runningRef.current && connect(), 1500)
      } else {
        setConn('idle')
      }
    }
  }, [sendFrame])

  const render = useCallback(() => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (video?.videoWidth && canvas) {
      const w = video.videoWidth
      const h = video.videoHeight
      if (canvas.width !== w) canvas.width = w
      if (canvas.height !== h) canvas.height = h
      const ctx = canvas.getContext('2d')
      ctx.save()
      if (mirrorRef.current) {
        ctx.translate(w, 0)
        ctx.scale(-1, 1)
      }
      ctx.drawImage(video, 0, 0, w, h)
      ctx.restore()
      drawDetections(ctx, resultRef.current, { width: w, height: h, mirror: mirrorRef.current })
    }
    rafRef.current = requestAnimationFrame(render)
  }, [videoRef])

  const begin = async () => {
    if (!(await start())) return
    runningRef.current = true
    resultRef.current = null
    connect()
    rafRef.current = requestAnimationFrame(render)
  }

  const end = useCallback(() => {
    runningRef.current = false
    cancelAnimationFrame(rafRef.current)
    const ws = wsRef.current
    wsRef.current = null
    ws?.close()
    stop()
    resultRef.current = null
    setConn('idle')
    setStats({ fps: 0, ms: 0 })
    setDetected({ faces: [], hands: 0 })
  }, [stop])

  useEffect(() => end, [end])

  const snapshot = async () => {
    setEnrollFile(await captureVideoFrame(videoRef.current))
  }

  return (
    <section className="live">
      <div className="live-main">
        <div className="video-wrap">
          <video ref={videoRef} playsInline muted className="visually-hidden" />
          <canvas ref={canvasRef} className={active ? '' : 'hidden'} />
          {!active && (
            <div className="video-placeholder">
              <VideoOff size={40} strokeWidth={1.5} />
              <p>Camera is off</p>
              <button className="btn btn-primary btn-lg" onClick={begin}><Play size={18} /> Start camera</button>
              {error && <div className="alert alert-error">{error}</div>}
            </div>
          )}
          {active && (
            <div className={`status-pill status-${conn}`}>
              {conn === 'live' ? <><span className="dot" />Live · {stats.fps} fps · {stats.ms} ms</> : conn === 'connecting' ? 'Connecting…' : conn === 'reconnecting' ? 'Reconnecting…' : 'Idle'}
            </div>
          )}
        </div>
      </div>

      <aside className="live-side stack">
        <div className="panel stack">
          <h3>Controls</h3>
          {active ? (
            <button className="btn btn-danger" onClick={end}><Square size={16} /> Stop camera</button>
          ) : (
            <button className="btn btn-primary" onClick={begin}><Play size={16} /> Start camera</button>
          )}
          <Toggle label="Face recognition" checked={faceOn} onChange={setFaceOn} />
          <Toggle label="Hand tracking" checked={handsOn} onChange={setHandsOn} />
          <Toggle label="Mirror view" checked={mirror} onChange={setMirror} />
        </div>

        <div className="panel stack">
          <h3>In view</h3>
          {!active ? (
            <p className="muted small">Start the camera to see detections.</p>
          ) : (
            <>
              {faceOn && (
                detected.faces.length ? (
                  <ul className="detected">
                    {detected.faces.map((n, i) => (
                      <li key={i} className={n === 'Unknown' ? 'unknown' : 'known'}>{n}</li>
                    ))}
                  </ul>
                ) : <p className="muted small">No faces</p>
              )}
              {handsOn && <p className="small with-icon"><Hand size={16} /> {detected.hands} hand{detected.hands === 1 ? '' : 's'}</p>}
            </>
          )}
        </div>

        <div className="panel stack">
          <h3>Enroll from camera</h3>
          <p className="muted small">Take a snapshot and save it as a new person or as another photo of someone who exists.</p>
          <button className="btn btn-ghost" disabled={!active} onClick={snapshot}><Camera size={16} /> Snapshot to add person</button>
        </div>
      </aside>

      {enrollFile && (
        <AddPersonModal
          initialFiles={[enrollFile]}
          onClose={() => setEnrollFile(null)}
          onSaved={onPeopleChanged}
        />
      )}
    </section>
  )
}

function Toggle({ label, checked, onChange }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track"><span className="toggle-thumb" /></span>
      {label}
    </label>
  )
}
