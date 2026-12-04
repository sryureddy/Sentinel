import { QueryClientProvider } from '@tanstack/react-query'
import { createBrowserRouter, RouterProvider } from 'react-router'

import { createQueryClient } from './api/queryClient.ts'
import { routes } from './routes.tsx'
import { ThemeProvider } from './theme/ThemeProvider.tsx'

const router = createBrowserRouter(routes)
const queryClient = createQueryClient()

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <RouterProvider router={router} />
      </ThemeProvider>
    </QueryClientProvider>
  )
}

export default App
