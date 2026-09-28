import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import Home from '../app/page';
import '../app/globals.css';

const root = document.getElementById('root');
if (!root) throw new Error('找不到桌面应用根节点');

createRoot(root).render(
  <StrictMode>
    <Home />
  </StrictMode>,
);
