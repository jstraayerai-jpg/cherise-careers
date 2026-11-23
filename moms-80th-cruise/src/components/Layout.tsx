import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { useStore } from '../lib/store'

export const NAV = [
  { to: '/options', label: 'Cruise Options' },
  { to: '/map', label: 'Map' },
  { to: '/compare', label: 'Compare' },
  { to: '/budget', label: 'Budget' },
  { to: '/amalfi', label: 'Amalfi Coast' },
  { to: '/decide', label: 'Decide Together' },
  { to: '/recommendation', label: 'Our Recommendation' },
]
export const NAV_MORE = [
  { to: '/checklist', label: 'Booking Checklist' },
  { to: '/summary', label: 'Printable Summary' },
  { to: '/present', label: 'Presentation Mode' },
  { to: '/research', label: 'Research & Sources' },
]

export function Layout({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  const isHome = loc.pathname === '/'
  const { state } = useStore()

  useEffect(() => {
    setOpen(false)
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  }, [loc.pathname])

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2">
        Skip to content
      </a>
      <header
        className={`no-print sticky top-0 z-50 border-b transition-colors ${
          isHome ? 'border-transparent bg-navy-deep/85 text-white backdrop-blur' : 'border-line bg-cream/95 text-navy backdrop-blur'
        }`}
      >
        <div className="container-page flex h-16 items-center gap-4 sm:h-[4.5rem]">
          <Link to="/" className={`flex items-center gap-3 no-underline ${isHome ? 'text-white' : 'text-navy'}`} aria-label="Home — Mom’s 80th">
            <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-9 w-9" />
            <span className="font-display text-xl font-semibold leading-none">
              Mom’s 80th
              <span className={`block text-[0.7rem] font-sans font-semibold uppercase tracking-[0.18em] ${isHome ? 'text-gold-bright' : 'text-terracotta'}`}>Mediterranean 2027</span>
            </span>
          </Link>
          <nav aria-label="Main" className="ml-auto hidden min-[1360px]:block">
            <ul className="flex items-center gap-1">
              {NAV.map((n) => (
                <li key={n.to}>
                  <NavLink
                    to={n.to}
                    className={({ isActive }) =>
                      `inline-flex min-h-11 items-center whitespace-nowrap rounded-full px-3 text-[0.95rem] font-semibold no-underline transition-colors ${
                        isActive
                          ? isHome
                            ? 'bg-white text-navy'
                            : 'bg-navy text-white'
                          : isHome
                            ? 'text-white hover:bg-white/15 hover:text-white'
                            : 'text-navy hover:bg-sand'
                      }`
                    }
                  >
                    {n.label}
                    {n.to === '/compare' && state.compare.length > 0 && (
                      <span className="ml-1.5 inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-gold-bright px-1.5 text-xs text-navy-deep">{state.compare.length}</span>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <button
            type="button"
            className={`btn btn-sm ml-auto min-[1360px]:ml-2 ${isHome ? 'btn-ghost-light' : 'btn-quiet'}`}
            aria-expanded={open}
            aria-controls="site-menu"
            onClick={() => setOpen((o) => !o)}
          >
            <span aria-hidden="true">{open ? '✕' : '☰'}</span> {open ? 'Close' : 'Menu'}
          </button>
        </div>
        {open && (
          <div id="site-menu" className="border-t border-line bg-cream text-ink shadow-lg">
            <div className="container-page grid gap-8 py-6 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <p className="eyebrow mb-2">Explore</p>
                <ul className="grid gap-1">
                  {[{ to: '/', label: 'Home' }, ...NAV].map((n) => (
                    <li key={n.to}>
                      <NavLink to={n.to} className="flex min-h-12 items-center rounded-xl px-3 text-lg font-semibold text-navy no-underline hover:bg-sand">
                        {n.label}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="eyebrow mb-2">Planning tools</p>
                <ul className="grid gap-1">
                  {NAV_MORE.map((n) => (
                    <li key={n.to}>
                      <NavLink to={n.to} className="flex min-h-12 items-center rounded-xl px-3 text-lg font-semibold text-navy no-underline hover:bg-sand">
                        {n.label}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </div>
              <TextSizeControl />
            </div>
          </div>
        )}
      </header>
      <main id="main" className="flex-1">
        {children}
      </main>
      <Footer />
    </div>
  )
}

export function TextSizeControl() {
  const { state, set } = useStore()
  const opts: { v: typeof state.textSize; label: string; cls: string }[] = [
    { v: 'normal', label: 'Standard', cls: 'text-base' },
    { v: 'large', label: 'Larger', cls: 'text-lg' },
    { v: 'xl', label: 'Largest', cls: 'text-xl' },
  ]
  return (
    <div>
      <p className="eyebrow mb-2">Text size</p>
      <div role="radiogroup" aria-label="Text size" className="flex flex-wrap gap-2">
        {opts.map((o) => (
          <button
            key={o.v}
            role="radio"
            aria-checked={state.textSize === o.v}
            onClick={() => set((s) => ({ ...s, textSize: o.v }))}
            className={`btn btn-sm ${state.textSize === o.v ? 'btn-primary' : 'btn-quiet'} ${o.cls}`}
          >
            A <span className="font-normal">{o.label}</span>
          </button>
        ))}
      </div>
      <p className="mt-3 text-sm text-muted">Your favourites, notes and settings are saved in this browser only.</p>
    </div>
  )
}

function Footer() {
  return (
    <footer className="no-print mt-20 bg-navy-deep text-white/85">
      <div className="container-page grid gap-8 py-12 md:grid-cols-3">
        <div>
          <p className="font-display text-2xl text-white">Mom’s 80th</p>
          <p className="mt-2 text-white/75">A Mediterranean celebration for six — late May / early June 2027.</p>
        </div>
        <div>
          <p className="eyebrow mb-3 text-gold-bright">Planning</p>
          <ul className="grid gap-2">
            {[...NAV.slice(0, 4), ...NAV_MORE].map((n) => (
              <li key={n.to}>
                <Link to={n.to} className="text-white/85 no-underline hover:text-white hover:underline">
                  {n.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="text-sm leading-relaxed text-white/75">
          <p>
            Prices and policies were researched on <strong className="text-white">23 November 2026</strong> from cruise-line websites and reputable agencies. Fares change daily and
            nothing here is a booking quote. Every figure shows whether it is confirmed, an agency figure, an estimate, or needs a quote.
          </p>
          <p className="mt-3">Photos from Wikimedia Commons under the credited free licences. Map data © OpenStreetMap contributors; coastline from Natural Earth (public domain).</p>
        </div>
      </div>
    </footer>
  )
}
