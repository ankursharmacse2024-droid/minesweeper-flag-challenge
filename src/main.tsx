import React, { Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const AdminPortal = React.lazy(() => import('./admin/AdminPortal.tsx'));

const isAdminRoute =
  typeof window !== 'undefined' &&
  (window.location.pathname === '/admin' || window.location.pathname.startsWith('/admin/'));

createRoot(document.getElementById('root')!).render(
  isAdminRoute ? (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#070B19] text-slate-300 flex items-center justify-center text-sm">
          Loading Administrator Portal...
        </div>
      }
    >
      <AdminPortal />
    </Suspense>
  ) : (
    <App />
  )
);
