import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { nameFromPath } from '../lib/files'
import { Dropzone, Modal, useToast } from './common'
import { X } from 'lucide-react'

/**
 * Import many people at once. Names come from folder names
 * (people/Jane Doe/1.jpg -> "Jane Doe") or, for loose files, from the
 * file name (john_smith_2.jpg -> "john smith"). Names can be edited before
 * uploading.
 */
export default function BulkImportModal({ onClose, onSaved }) {
  const toast = useToast()
  const [groups, setGroups] = useState([]) // [{ key, name, files, result }]
  const [append, setAppend] = useState(true)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState(0)

  const addFiles = (items) => {
    setGroups((prev) => {
      const map = new Map(prev.map((g) => [g.key, { ...g, files: [...g.files] }]))
      for (const { file, path } of items) {
        const key = nameFromPath(path) || 'Unnamed'
        if (!map.has(key)) map.set(key, { key, name: key, files: [], result: null })
        map.get(key).files.push(file)
      }
      return [...map.values()].sort((a, b) => a.name.localeCompare(b.name))
    })
  }

  const update = (key, patch) => setGroups((gs) => gs.map((g) => (g.key === key ? { ...g, ...patch } : g)))
  const remove = (key) => setGroups((gs) => gs.filter((g) => g.key !== key))

  const pending = groups.filter((g) => !g.result?.done)
  const totalFiles = groups.reduce((n, g) => n + g.files.length, 0)

  const run = async () => {
    setRunning(true)
    setProgress(0)
    let saved = 0
    for (const [i, g] of pending.entries()) {
      update(g.key, { result: { busy: true } })
      try {
        const res = await api.addPerson(g.name.trim(), g.files, { append })
        saved += res.added.length
        update(g.key, { result: { done: true, added: res.added.length, rejected: res.rejected } })
      } catch (e) {
        update(g.key, {
          result: { error: e.message, added: e.body?.added?.length || 0, rejected: e.body?.rejected || [] },
        })
      }
      setProgress(i + 1)
    }
    setRunning(false)
    if (saved) {
      toast(`Imported ${saved} photo${saved > 1 ? 's' : ''}`, 'success')
      onSaved?.()
    }
  }

  const allDone = groups.length > 0 && pending.length === 0

  return (
    <Modal title="Bulk import" onClose={onClose} wide>
      <div className="stack">
        <Dropzone onFiles={addFiles} folders>
          Drop photos or folders here
          <div className="muted small">
            One folder per person (<code>Jane Doe/1.jpg</code>) or name the files (<code>jane_doe_1.jpg</code>)
          </div>
        </Dropzone>

        {groups.length > 0 && (
          <table className="table">
            <thead>
              <tr><th>Person</th><th>Photos</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.key}>
                  <td>
                    <input
                      className="inline-input"
                      value={g.name}
                      disabled={running || g.result?.done}
                      onChange={(e) => update(g.key, { name: e.target.value })}
                    />
                  </td>
                  <td><GroupThumbs files={g.files} /></td>
                  <td><GroupStatus result={g.result} /></td>
                  <td>
                    {!running && !g.result?.done && (
                      <button className="icon-btn" onClick={() => remove(g.key)} aria-label="Remove"><X size={16} /></button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <div className="row between">
          <label className="check">
            <input type="checkbox" checked={append} onChange={(e) => setAppend(e.target.checked)} disabled={running} />
            Add photos to people who already exist
          </label>
          <div className="row">
            {running && <span className="muted small">{progress} / {pending.length + progress}</span>}
            <button className="btn btn-ghost" onClick={onClose}>{allDone ? 'Close' : 'Cancel'}</button>
            {!allDone && (
              <button className="btn btn-primary" disabled={running || !pending.length} onClick={run}>
                {running ? 'Importing…' : `Import ${pending.length} ${pending.length === 1 ? 'person' : 'people'} (${totalFiles} photos)`}
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}

function GroupThumbs({ files }) {
  const shown = files.slice(0, 6)
  const urls = useMemo(() => shown.map((f) => URL.createObjectURL(f)), [files]) // eslint-disable-line
  useEffect(() => () => urls.forEach(URL.revokeObjectURL), [urls])
  return (
    <div className="mini-thumbs">
      {urls.map((u, i) => <img key={i} src={u} alt="" />)}
      {files.length > shown.length && <span className="muted small">+{files.length - shown.length}</span>}
    </div>
  )
}

function GroupStatus({ result }) {
  if (!result) return <span className="muted small">Ready</span>
  if (result.busy) return <span className="badge">Uploading…</span>
  const rejected = result.rejected?.length || 0
  return (
    <div className="small">
      {result.added > 0 && <span className="badge badge-success">{result.added} saved</span>}{' '}
      {rejected > 0 && (
        <span className="badge badge-warn" title={result.rejected.map((r) => `${r.file}: ${r.reason}`).join('\n')}>
          {rejected} rejected
        </span>
      )}
      {result.error && !rejected && <span className="badge badge-error">{result.error}</span>}
    </div>
  )
}
