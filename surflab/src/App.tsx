import { BookOpen, MessageCircle, NotebookPen, Sun, TrendingUp } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { createBrowserRouter, NavLink, Outlet, RouterProvider, ScrollRestoration } from 'react-router'
import { AppDataProvider, ToastProvider } from './data/AppData'
import type { Store } from './data/store'
import { CoachScreen } from './screens/Coach'
import { FootageCompare, FootageDetail, FootageList } from './screens/Footage'
import { AddSource, KnowledgeScreen, SourceDetail } from './screens/Knowledge'
import { LogScreen, SessionDetail, SessionList } from './screens/Log'
import { ObjectiveEditor, ProgressScreen, SkillDetail, HistoryScreen } from './screens/Progress'
import { SettingsScreen } from './screens/Settings'
import { TodayScreen } from './screens/Today'
import { cx } from './ui/kit'

const INSTANCE = Math.random().toString(36).slice(2)

const TABS = [
  { to: '/', label: 'Today', icon: Sun, end: true },
  { to: '/log', label: 'Log', icon: NotebookPen },
  { to: '/coach', label: 'Coach', icon: MessageCircle },
  { to: '/knowledge', label: 'Knowledge', icon: BookOpen },
  { to: '/progress', label: 'Progress', icon: TrendingUp },
]

function TabBar() {
  return (
    <nav aria-label="Main" className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper/95 backdrop-blur">
      <ul className="mx-auto flex max-w-xl">
        {TABS.map(({ to, label, icon: Icon, end }) => (
          <li key={to} className="flex-1">
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) => cx('flex h-[58px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium', isActive ? 'text-sea-deep' : 'text-ink-3')}
            >
              {({ isActive }) => (
                <>
                  <Icon size={23} strokeWidth={isActive ? 2.2 : 1.7} />
                  {label}
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

function Layout() {
  return (
    <>
      <main>
        <Outlet />
      </main>
      <TabBar />
      {/* A fresh page load has the shared key "default": give it a unique key so it opens at the top
          instead of at the last page's scroll position. In-app back/forward still restores. */}
      <ScrollRestoration getKey={(loc) => (loc.key === 'default' ? `${loc.pathname}#${INSTANCE}` : loc.key)} />
    </>
  )
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <TodayScreen /> },
      { path: '/log', element: <LogScreen /> },
      { path: '/sessions', element: <SessionList /> },
      { path: '/sessions/:id', element: <SessionDetail /> },
      { path: '/coach', element: <CoachScreen /> },
      { path: '/knowledge', element: <KnowledgeScreen /> },
      { path: '/knowledge/add', element: <AddSource /> },
      { path: '/knowledge/source/:id', element: <SourceDetail /> },
      { path: '/progress', element: <ProgressScreen /> },
      { path: '/progress/history', element: <HistoryScreen /> },
      { path: '/progress/skill/:id', element: <SkillDetail /> },
      { path: '/progress/objective/:id', element: <ObjectiveEditor /> },
      { path: '/footage', element: <FootageList /> },
      { path: '/footage/compare', element: <FootageCompare /> },
      { path: '/footage/:id', element: <FootageDetail /> },
      { path: '/settings', element: <SettingsScreen /> },
      { path: '*', element: <TodayScreen /> },
    ],
  },
])

function Gate({ store, persistent }: { store: Store; persistent: boolean }) {
  useSyncExternalStore(store.subscribe, store.getSnapshot)
  if (store.status === 'loading') {
    return <div className="flex min-h-dvh items-center justify-center font-serif text-[22px] text-ink-3">SurfLab</div>
  }
  if (store.status === 'error') {
    return (
      <div className="mx-auto max-w-md px-6 pt-24">
        <h1 className="font-serif text-[30px]">SurfLab could not open its storage</h1>
        <p className="mt-3 text-ink-2">{store.loadError}</p>
        <p className="mt-3 text-ink-3">
          Your data lives in this browser’s storage. Private browsing, a full disk, or another open SurfLab tab can block it. Nothing has been deleted.
        </p>
        <button className="mt-6 h-12 rounded-full bg-sea-deep px-6 text-white" onClick={() => location.reload()}>
          Try again
        </button>
      </div>
    )
  }
  return (
    <>
      {!persistent && (
        <div className="bg-warn-50 px-4 py-2 text-center text-[14px] text-warn">This browser has no storage: nothing will be kept after you close it.</div>
      )}
      <RouterProvider router={router} />
    </>
  )
}

export function App({ store, persistent }: { store: Store; persistent: boolean }) {
  return (
    <ToastProvider>
      <AppDataProvider store={store}>
        <Gate store={store} persistent={persistent} />
      </AppDataProvider>
    </ToastProvider>
  )
}
