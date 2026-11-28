import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './ui/styles.css';

if (new URLSearchParams(location.search).get('view') === 'models') {
  void import('./model-preview').then(({ startModelPreview }) => startModelPreview(document.getElementById('root')!));
} else {
  createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
}
