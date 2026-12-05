import type { RouteObject } from 'react-router'

import { RequireAuth } from './auth/RequireAuth.tsx'
import { AppLayout } from './layouts/AppLayout.tsx'
import { AuthLayout } from './layouts/AuthLayout.tsx'
import { DashboardPage } from './pages/DashboardPage.tsx'
import { FindingDetailPage } from './pages/FindingDetailPage.tsx'
import { FindingsPage } from './pages/FindingsPage.tsx'
import { LoginPage } from './pages/LoginPage.tsx'
import { NotFoundPage } from './pages/NotFoundPage.tsx'
import { RouteErrorPage } from './pages/RouteErrorPage.tsx'
import { ScanDetailPage } from './pages/ScanDetailPage.tsx'
import { ScansPage } from './pages/ScansPage.tsx'
import { TargetsPage } from './pages/TargetsPage.tsx'

/** Route tree shared by the browser router (main.tsx) and memory routers in tests. */
export const routes: RouteObject[] = [
  {
    element: <AuthLayout />,
    errorElement: <RouteErrorPage />,
    children: [{ path: '/login', element: <LoginPage /> }],
  },
  {
    path: '/',
    element: (
      <RequireAuth>
        <AppLayout />
      </RequireAuth>
    ),
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'targets', element: <TargetsPage /> },
      { path: 'scans', element: <ScansPage /> },
      { path: 'scans/:scanId', element: <ScanDetailPage /> },
      { path: 'findings', element: <FindingsPage /> },
      { path: 'findings/:findingId', element: <FindingDetailPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]
