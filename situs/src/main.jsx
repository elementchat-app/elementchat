import { createRoot, hydrateRoot } from 'react-dom/client';
import App from './App.jsx';
import './gaya.css';
const root = document.getElementById('root');
if (root.firstChild) hydrateRoot(root, <App />); else createRoot(root).render(<App />);
