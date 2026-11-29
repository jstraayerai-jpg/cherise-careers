import { BookOpen, Hammer, Home, Sprout } from 'lucide-react'
import type { ReactNode } from 'react'
import { NavLink } from 'react-router'
import { cx } from './kit'

const TABS = [
  { to: '/build', label: 'Build', icon: Hammer },
  { to: '/live', label: 'Live', icon: BookOpen },
  { to: '/improve', label: 'Improve', icon: Sprout },
  { to: '/household', label: 'Household', icon: Home },
] as const

/** The frame around the three modes: tabs along the bottom on a phone, along the top on a larger screen. */
export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh">
      <header className="no-print sticky top-0 z-20 hidden border-b border-line bg-paper/90 backdrop-blur sm:block">
        <nav aria-label="Main" className="mx-auto flex max-w-2xl items-center gap-1 px-8">
          <span className="mr-auto font-serif text-lg font-medium">Common Ground</span>
          {TABS.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={({ isActive }) =>
                cx(
                  'flex min-h-14 items-center border-b-2 px-4 text-base font-semibold transition-colors',
                  isActive ? 'border-sage-700 text-sage-800' : 'border-transparent text-ink-soft hover:text-ink',
                )
              }
            >
              {tab.label}
            </NavLink>
          ))}
        </nav>
      </header>

      {children}

      <nav aria-label="Main" className="no-print safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 backdrop-blur sm:hidden">
        <ul className="mx-auto grid max-w-md grid-cols-4">
          {TABS.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <NavLink
                to={to}
                className={({ isActive }) =>
                  cx(
                    'flex min-h-14 flex-col items-center justify-center gap-0.5 pt-2 text-xs font-semibold transition-colors',
                    isActive ? 'text-sage-800' : 'text-ink-faint',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon aria-hidden className="size-6" strokeWidth={isActive ? 2.2 : 1.7} />
                    <span>{label}</span>
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
