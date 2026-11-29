import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import '../shared/toolbox.css';
import '../shared/toolbox.js';
import './index.css';
import './flashcards/flashcards.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
