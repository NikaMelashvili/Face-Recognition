import { useCallback, useEffect, useState } from 'react'
import { api } from './api'
import { useToast } from './components/common'
import LiveView from './components/LiveView'
import PeopleView from './components/PeopleView'
import RecognizeView from './components/RecognizeView'
import { Images, ScanFace, Users, Video } from 'lucide-react'

const TABS = [
  { id: 'live', label: 'Live', icon: Video },
  { id: 'people', label: 'People', icon: Users },
  { id: 'recognize', label: 'Recognize photo', icon: Images },
]

const tabFromHash = () => TABS.find((t) => `#${t.id}` === location.hash)?.id || 'live'

export default function App() {
  const toast = useToast()
  const [tab, setTab] = useState(tabFromHash)
  const [people, setPeople] = useState([])
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    try {
      setPeople(await api.people())
    } catch (e) {
      toast(`Could not load people: ${e.message}`, 'error')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => { reload() }, [reload])
  useEffect(() => {
    const onHash = () => setTab(tabFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  return (
    <div className="app">
      <nav className="nav">
        <div className="brand"><ScanFace size={24} /> FaceID</div>
        {TABS.map((t) => (
          <a key={t.id} href={`#${t.id}`} className={`nav-link ${tab === t.id ? 'active' : ''}`}>
            <t.icon size={18} /> {t.label}
            {t.id === 'people' && people.length > 0 && <span className="count">{people.length}</span>}
          </a>
        ))}
      </nav>
      <main className="content">
        {tab === 'live' && <LiveView onPeopleChanged={reload} />}
        {tab === 'people' && <PeopleView people={people} loading={loading} reload={reload} />}
        {tab === 'recognize' && <RecognizeView onPeopleChanged={reload} />}
      </main>
    </div>
  )
}
