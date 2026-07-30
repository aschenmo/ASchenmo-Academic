import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ToastHost } from './components/ToastHost';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <ToastHost />
  </React.StrictMode>,
);
