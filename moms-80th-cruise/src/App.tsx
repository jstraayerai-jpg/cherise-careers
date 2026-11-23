import { useEffect } from 'react'
import { HashRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Layout } from './components/Layout'
import { StoreProvider, decodeState, useStore } from './lib/store'
import Home from './pages/Home'
import Options from './pages/Options'
import CruiseDetail from './pages/CruiseDetail'
import MapPage from './pages/MapPage'
import Compare from './pages/Compare'
import Budget from './pages/Budget'
import Amalfi from './pages/Amalfi'
import Decide from './pages/Decide'
import Recommendation from './pages/Recommendation'
import Checklist from './pages/Checklist'
import Summary from './pages/Summary'
import Research from './pages/Research'
import Present from './pages/Present'
import NotFound from './pages/NotFound'

/** Opening a share link (#/...?s=CODE) loads that family snapshot into this browser. */
function ShareImporter() {
  const loc = useLocation()
  const nav = useNavigate()
  const { importState } = useStore()
  useEffect(() => {
    const code = new URLSearchParams(loc.search).get('s')
    if (!code) return
    const s = decodeState(code)
    if (s) importState(s)
    nav(loc.pathname + '?imported=1', { replace: true })
  }, [loc.search, loc.pathname, importState, nav])
  return null
}

export default function App() {
  return (
    <StoreProvider>
      <HashRouter>
        <ShareImporter />
        <Routes>
          <Route path="/present" element={<Present />} />
          <Route path="/present/:id" element={<Present />} />
          <Route
            path="*"
            element={
              <Layout>
                <Routes>
                  <Route path="/" element={<Home />} />
                  <Route path="/options" element={<Options />} />
                  <Route path="/cruise/:id" element={<CruiseDetail />} />
                  <Route path="/map" element={<MapPage />} />
                  <Route path="/compare" element={<Compare />} />
                  <Route path="/budget" element={<Budget />} />
                  <Route path="/amalfi" element={<Amalfi />} />
                  <Route path="/decide" element={<Decide />} />
                  <Route path="/recommendation" element={<Recommendation />} />
                  <Route path="/checklist" element={<Checklist />} />
                  <Route path="/summary" element={<Summary />} />
                  <Route path="/research" element={<Research />} />
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </Layout>
            }
          />
        </Routes>
      </HashRouter>
    </StoreProvider>
  )
}
