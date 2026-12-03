import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import { NoteEditor } from '../../src/features/editor/NoteEditor'
import type { NoteDto } from '../../src/shared/tauri/contracts'
import '../../src/app/app.css'
import '../../src/app/prototype-exact.css'
import '../../src/app/ux-fixes.css'
const note: NoteDto = {
  id: 'slash-test', categoryId: '', title: 'Slash test', document: { schemaVersion: 1, type: 'doc', content: [{ type: 'paragraph' }] },
  plainText: '', contentHash: '', revision: 1, isFavorite: false, isArchived: false, deletedAt: null, mood: null,
  createdAt: '2026-11-07T00:00:00Z', updatedAt: '2026-11-07T00:00:00Z',
}
function Fixture() {
  const [current, setCurrent] = useState(note)
  return <><button id="switch-note" onClick={() => setCurrent({ ...note, id: current.id + '-next' })}>Switch note</button>
    <div className="reading-layout" style={{ height: '90vh', width: '100%', gridTemplateColumns: 'minmax(0,1fr)' }}>
      <NoteEditor note={current} onChange={() => {}} onMoodChange={() => {}}
        onAddAttachment={async file => { await new Promise(resolve => setTimeout(resolve, 200)); return { id: 'test-attachment', originalFileName: file.name } as never }} />
    </div></>
}
createRoot(document.getElementById('root')!).render(<Fixture />)
