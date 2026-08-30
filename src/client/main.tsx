import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import './styles.css';

async function loadOverview() {
  const response = await fetch('/api/overview');
  if (!response.ok) throw new Error(`Overview request failed with ${response.status}.`);
  return response.json();
}

const root = createRoot(document.getElementById('root')!);

loadOverview()
  .then((overview) => {
    root.render(
      <StrictMode>
        <App initialOverview={overview} />
      </StrictMode>,
    );
  })
  .catch((error: unknown) => {
    root.render(
      <div className="loading">
        <span>COHORTLINE / CONNECTION FAULT</span>
        <strong>{error instanceof Error ? error.message : String(error)}</strong>
      </div>,
    );
  });
