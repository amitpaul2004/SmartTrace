import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import App from './App';
import './style.css';
const CustomerPortal = React.lazy(() => import('./CustomerPortal'));
const portal = (
  <React.Suspense fallback={<p role="status">Loading traceability...</p>}>
    <CustomerPortal />
  </React.Suspense>
);
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/trace/retailer/:publicToken" element={portal} />
        <Route path="/trace/retailer/:publicToken/crate/:crateCode" element={portal} />
        <Route path="/trace/:tag" element={portal} />
        <Route path="/trace-search/:tag?" element={portal} />
        <Route path="*" element={<App />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>,
);
