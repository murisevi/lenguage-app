import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { router } from './router.tsx';
import { LearnerProvider } from './state/LearnerProvider.tsx';
import './styles.css';

const queryClient = new QueryClient();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <LearnerProvider>
        <RouterProvider router={router} />
      </LearnerProvider>
    </QueryClientProvider>
  </StrictMode>
);
