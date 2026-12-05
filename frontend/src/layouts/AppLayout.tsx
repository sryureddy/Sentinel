import { useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'

import { UserMenu } from '../auth/UserMenu.tsx'
import { ThemeToggle } from '../theme/ThemeToggle.tsx'
import { NAV_ITEMS } from './navigation.ts'

function navLinkClass({ isActive }: { isActive: boolean }): string {
  const base =
    'block rounded-md px-3 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none'
  return isActive
    ? `${base} bg-accent-soft text-accent`
    : `${base} text-muted hover:bg-surface-muted hover:text-fg`
}

function Brand() {
  return (
    <Link to="/" className="text-lg font-semibold tracking-tight">
      Sentinel
    </Link>
  )
}

function NavList() {
  return (
    <ul className="space-y-1">
      {NAV_ITEMS.map((item) => (
        <li key={item.to}>
          <NavLink to={item.to} end={item.end ?? false} className={navLinkClass}>
            {item.label}
          </NavLink>
        </li>
      ))}
    </ul>
  )
}

export function AppLayout() {
  const { pathname } = useLocation()
  // The menu remembers the path it was opened on, so navigating closes it without an effect.
  const [menuOpenedAt, setMenuOpenedAt] = useState<string | null>(null)
  const menuOpen = menuOpenedAt === pathname

  return (
    <div className="min-h-screen md:flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-border bg-surface md:flex">
        <div className="flex h-16 items-center px-5">
          <Brand />
        </div>
        <nav aria-label="Main" className="flex-1 px-3">
          <NavList />
        </nav>
        <div className="border-t border-border p-4">
          <UserMenu />
          <div className="mt-4">
            <ThemeToggle />
          </div>
        </div>
      </aside>

      {/* Mobile top bar */}
      <div className="flex h-14 items-center justify-between border-b border-border bg-surface px-4 md:hidden">
        <Brand />
        <button
          type="button"
          aria-expanded={menuOpen}
          aria-controls="mobile-nav"
          onClick={() => {
            setMenuOpenedAt(menuOpen ? null : pathname)
          }}
          className="rounded-md px-3 py-1.5 text-sm font-medium text-muted hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
        >
          {menuOpen ? 'Close menu' : 'Menu'}
        </button>
      </div>

      {menuOpen && (
        <nav
          id="mobile-nav"
          aria-label="Mobile"
          className="border-b border-border bg-surface px-3 py-3 md:hidden"
        >
          <NavList />
          <div className="mt-3 border-t border-border px-3 pt-3">
            <UserMenu />
            <div className="mt-3">
              <ThemeToggle />
            </div>
          </div>
        </nav>
      )}

      <main id="main-content" className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
        <Outlet />
      </main>
    </div>
  )
}
