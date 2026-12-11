import { HashRouter, Route, Routes } from 'react-router-dom'
import BoardListener from './screens/BoardListener'
import ClipMaker from './screens/ClipMaker'
import EditSoon from './screens/EditSoon'
import Ideas from './screens/Ideas'
import Library from './screens/Library'
import Listener from './screens/Listener'
import Missing from './screens/Missing'
import RoughCut from './screens/RoughCut'
import Upload from './screens/Upload'

// Hash-based addresses (…/#/e/123/cut) so the app works on any static host.
export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<Library />} />
        <Route path="/e/:id/ideas" element={<Ideas />} />
        <Route path="/e/:id/cut" element={<RoughCut />} />
        <Route path="/e/:id/edit" element={<EditSoon />} />
        <Route path="/e/:id/upload" element={<Upload />} />
        <Route path="/e/:id/clip" element={<ClipMaker />} />
        <Route path="/l/:slug" element={<Listener />} />
        <Route path="/i/:slug" element={<BoardListener />} />
        <Route path="*" element={<Missing text="Nothing here." />} />
      </Routes>
    </HashRouter>
  )
}
