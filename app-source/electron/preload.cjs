const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  showEmojiPanel: () => ipcRenderer.invoke('show-emoji-panel'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  openFile: (name, data) => ipcRenderer.invoke('open-file', name, data),
  onUndo: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('app-undo', handler);
    return () => ipcRenderer.removeListener('app-undo', handler);
  },
  onMenu: (callback) => {
    const handler = (_e, action) => callback(action);
    ipcRenderer.on('app-menu', handler);
    return () => ipcRenderer.removeListener('app-menu', handler);
  },
  printHtml: (html) => ipcRenderer.invoke('print-html', html),
  openNoteWindow: (pageId, noteId) => ipcRenderer.invoke('open-note-window', pageId, noteId),
  calendar: (req) => ipcRenderer.invoke('calendar', req),
  onFullscreen: (callback) => {
    const handler = (_e, on) => callback(!!on);
    ipcRenderer.on('app-fullscreen', handler);
    return () => ipcRenderer.removeListener('app-fullscreen', handler);
  },
  onRedo: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('app-redo', handler);
    return () => ipcRenderer.removeListener('app-redo', handler);
  },
});
