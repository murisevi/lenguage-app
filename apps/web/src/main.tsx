import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { router } from './router.tsx';
import { LearnerProvider } from './state/LearnerProvider.tsx';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LearnerProvider>
      <RouterProvider router={router} />
    </LearnerProvider>
  </StrictMode>
);
