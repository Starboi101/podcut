import { HashRouter, Route, Routes } from 'react-router-dom'
import { MotionDirector } from './lib/motion'
import AllIdeas from './screens/AllIdeas'
import BoardListener from './screens/BoardListener'
import ClipMaker from './screens/ClipMaker'
import EditRoom from './screens/EditRoom'
import Ideas from './screens/Ideas'
import Library from './screens/Library'
import Listener from './screens/Listener'
import Join from './screens/Join'
import Missing from './screens/Missing'
import Plans from './screens/Plans'
import { UpgradeSheet } from './components/UpgradeSheet'
import { FirstRun } from './screens/Onboarding'
import NotesInbox from './screens/NotesInbox'
import ResetPassword from './screens/ResetPassword'
import RoughCut from './screens/RoughCut'
import Settings from './screens/Settings'
import Teams from './screens/Teams'
import Upload from './screens/Upload'

// Hash-based addresses (…/#/e/123/cut) so the app works on any static host.
export default function App() {
  return (
    <HashRouter>
      <MotionDirector />
      <Routes>
        <Route path="/" element={<Library />} />
        <Route path="/ideas" element={<AllIdeas />} />
        <Route path="/notes" element={<NotesInbox />} />
        <Route path="/teams" element={<Teams />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/plans" element={<Plans />} />
        <Route path="/e/:id/ideas" element={<Ideas />} />
        <Route path="/e/:id/cut" element={<RoughCut />} />
        <Route path="/e/:id/edit" element={<EditRoom />} />
        <Route path="/e/:id/upload" element={<Upload />} />
        <Route path="/e/:id/clip" element={<ClipMaker />} />
        <Route path="/l/:slug" element={<Listener />} />
        <Route path="/i/:slug" element={<BoardListener />} />
        <Route path="/join/:token" element={<Join />} />
        <Route path="/reset" element={<ResetPassword />} />
        <Route path="*" element={<Missing text="Nothing here." />} />
      </Routes>
      <UpgradeSheet />
      <FirstRun />
    </HashRouter>
  )
}
