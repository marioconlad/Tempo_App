import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { NoteWindow } from './components/NoteWindow';
import './index.css';

// "#note=<pageId>/<noteId>" opens a single note in its own window
const m = /^#note=([^/]+)\/(.+)$/.exec(window.location.hash);
createRoot(document.getElementById('root')!).render(
  m ? <NoteWindow pageId={decodeURIComponent(m[1])} noteId={decodeURIComponent(m[2])} /> : <App />
);
