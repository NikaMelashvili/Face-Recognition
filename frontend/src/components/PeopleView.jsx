import { useState } from 'react'
import { api, faceImageUrl } from '../api'
import AddPersonModal from './AddPersonModal'
import BulkImportModal from './BulkImportModal'
import { Modal, useToast } from './common'
import { FolderInput, Plus, Search, Trash2, UserPlus, X } from 'lucide-react'

export default function PeopleView({ people, loading, reload }) {
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const [bulk, setBulk] = useState(false)
  const [selected, setSelected] = useState(null)

  const filtered = people.filter((p) => p.name.toLowerCase().includes(query.toLowerCase()))
  const photoCount = people.reduce((n, p) => n + p.faces.length, 0)
  const current = selected && people.find((p) => p.name === selected)

  return (
    <section className="stack">
      <div className="toolbar">
        <div>
          <h1>People</h1>
          <p className="muted">{people.length} people · {photoCount} photos</p>
        </div>
        <div className="row">
          <div className="search-wrap"><Search size={16} /><input className="search" placeholder="Search…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
          <button className="btn btn-ghost" onClick={() => setBulk(true)}><FolderInput size={16} /> Bulk import</button>
          <button className="btn btn-primary" onClick={() => setAdding(true)}><UserPlus size={16} /> Add person</button>
        </div>
      </div>

      {loading && !people.length ? (
        <p className="muted">Loading…</p>
      ) : !people.length ? (
        <div className="empty">
          <h3>No one here yet</h3>
          <p className="muted">Add a person with a few photos, or bulk-import a folder of photos.</p>
          <div className="row center">
            <button className="btn btn-primary" onClick={() => setAdding(true)}><UserPlus size={16} /> Add person</button>
            <button className="btn btn-ghost" onClick={() => setBulk(true)}><FolderInput size={16} /> Bulk import</button>
          </div>
        </div>
      ) : (
        <div className="grid">
          {filtered.map((p) => (
            <button key={p.name} className="card person-card" onClick={() => setSelected(p.name)}>
              <img src={faceImageUrl(p.faces[0].id, 320)} alt={p.name} loading="lazy" />
              <div className="person-meta">
                <strong>{p.name}</strong>
                <span className="muted small">{p.faces.length} photo{p.faces.length > 1 ? 's' : ''}</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {adding && <AddPersonModal onClose={() => setAdding(false)} onSaved={reload} />}
      {bulk && <BulkImportModal onClose={() => setBulk(false)} onSaved={reload} />}
      {current && (
        <PersonModal
          person={current}
          onClose={() => setSelected(null)}
          onRenamed={(n) => { setSelected(n); reload() }}
          reload={reload}
        />
      )}
    </section>
  )
}

function PersonModal({ person, onClose, onRenamed, reload }) {
  const toast = useToast()
  const [name, setName] = useState(person.name)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)

  const rename = async (e) => {
    e.preventDefault()
    const newName = name.trim()
    if (!newName || newName === person.name) return
    setBusy(true)
    try {
      await api.renamePerson(person.name, newName)
      toast(`Renamed to ${newName}`, 'success')
      onRenamed(newName)
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const deletePerson = async () => {
    if (!confirm(`Delete ${person.name} and all ${person.faces.length} photos?`)) return
    try {
      await api.deletePerson(person.name)
      toast(`Deleted ${person.name}`, 'success')
      onClose()
      reload()
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  const deletePhoto = async (id) => {
    if (person.faces.length === 1 && !confirm(`This is the last photo. Delete ${person.name}?`)) return
    try {
      await api.deleteFace(id)
      if (person.faces.length === 1) onClose()
      reload()
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  return (
    <Modal title={person.name} onClose={onClose} wide>
      <div className="stack">
        <form className="row" onSubmit={rename}>
          <input className="grow" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name" />
          <button className="btn btn-ghost" disabled={busy || name.trim() === person.name || !name.trim()}>Rename</button>
        </form>

        <div className="photo-grid">
          {person.faces.map((f) => (
            <div key={f.id} className="photo">
              <a href={faceImageUrl(f.id)} target="_blank" rel="noreferrer">
                <img src={faceImageUrl(f.id, 320)} alt="" loading="lazy" />
              </a>
              <button className="thumb-remove" onClick={() => deletePhoto(f.id)} title="Delete photo"><X size={14} /></button>
              {f.created_at && <span className="photo-date">{new Date(f.created_at).toLocaleDateString()}</span>}
            </div>
          ))}
          <button className="photo photo-add" onClick={() => setAdding(true)}>
            <Plus size={28} strokeWidth={1.5} />Add photos
          </button>
        </div>

        <div className="row between">
          <button className="btn btn-danger" onClick={deletePerson}><Trash2 size={16} /> Delete person</button>
          <button className="btn btn-ghost" onClick={onClose}>Close</button>
        </div>
      </div>
      {adding && (
        <AddPersonModal existingName={person.name} onClose={() => setAdding(false)} onSaved={reload} />
      )}
    </Modal>
  )
}
