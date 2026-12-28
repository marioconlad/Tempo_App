const { app, BrowserWindow, Menu, ipcMain, shell, screen } = require('electron');
const path = require('path');
const fs = require('fs');

// Startup errors: print them and keep a copy in ~/Library/Application Support/Tempo/startup-error.log
function logStartupError(where, err) {
  const msg = `[${new Date().toISOString()}] ${where}: ${(err && err.stack) || err}\n`;
  try { console.error(msg); } catch (_) {}
  try {
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'startup-error.log'), msg);
  } catch (_) {}
}
process.on('uncaughtException', (e) => logStartupError('uncaughtException', e));
process.on('unhandledRejection', (e) => logStartupError('unhandledRejection', e));

app.setName('Tempo');

// Handle external URL requests safely in default browser
ipcMain.handle('show-emoji-panel', () => {
  if (process.platform === 'darwin') app.showEmojiPanel();
  return process.platform === 'darwin';
});

const { runCalendar } = require('./calendar.cjs');

// Print a note: a hidden window with the prepared page, then the macOS print dialog (also "Save as PDF")
ipcMain.handle('print-html', async (_, html) => {
  // Make a PDF of the note and open it in Preview: print (⌘P) or keep it from there.
  const os = require('os');
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const htmlFile = path.join(os.tmpdir(), `tempo-print-${Date.now()}.html`);
  const title = (String(html || '').match(/<title>([^<]*)<\/title>/) || [])[1] || 'Note';
  const safe = title.replace(/&amp;/g, '&').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 80) || 'Note';
  const pdfFile = path.join(os.tmpdir(), `${safe} ${stamp}.pdf`);
  fs.writeFileSync(htmlFile, String(html || ''), 'utf8');
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  try {
    await w.loadFile(htmlFile);
    const pdf = await w.webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { marginType: 'default' } });
    fs.writeFileSync(pdfFile, pdf);
    const err = await shell.openPath(pdfFile);
    return { ok: !err, file: pdfFile, error: err || undefined };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  } finally {
    if (!w.isDestroyed()) w.close();
    try { fs.unlinkSync(htmlFile); } catch {}
  }
});

// Notes in their own window (one window per note)
const noteWindows = new Map();
ipcMain.handle('open-note-window', (_, pageId, noteId) => {
  const key = `${pageId}/${noteId}`;
  const open = noteWindows.get(key);
  if (open && !open.isDestroyed()) {
    open.focus();
    return true;
  }
  const w = new BrowserWindow({
    width: 900,
    height: 900,
    minWidth: 480,
    minHeight: 400,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 14 },
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });
  noteWindows.set(key, w);
  w.on('closed', () => noteWindows.delete(key));
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?:|mailto:)/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  const hash = `note=${encodeURIComponent(pageId)}/${encodeURIComponent(noteId)}`;
  w.loadFile(path.join(__dirname, '../dist/index.html'), { hash }).catch(() => w.loadURL('http://localhost:3000/#' + hash));
  return true;
});
ipcMain.handle('calendar', (_, req) => runCalendar(req));

ipcMain.handle('open-file', async (_, name, data) => {
  try {
    const fs = require('fs');
    const os = require('os');
    const dir = path.join(os.tmpdir(), 'tempo-docs');
    fs.mkdirSync(dir, { recursive: true });
    const safe = String(name || 'file').replace(/[\\/:*?"<>|]/g, '_');
    const file = path.join(dir, safe);
    fs.writeFileSync(file, Buffer.from(data));
    const err = await shell.openPath(file);
    return err ? false : true;
  } catch (e) {
    return false;
  }
});

ipcMain.handle('open-external', (_, url) => {
  if (url && (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('mailto:'))) {
    shell.openExternal(url);
    return true;
  }
  return false;
});

function createApplicationMenu(win) {
  const isMac = process.platform === 'darwin';

  const send = (action) => (_, focusedWindow) => {
    const w = focusedWindow || win;
    if (w) w.webContents.send('app-menu', action);
  };
  const go = (label, view, key) => ({ label, accelerator: `CmdOrCtrl+${key}`, click: send(`go-${view}`) });

  const template = [
    ...(isMac
      ? [
          {
            label: 'Tempo',
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { label: 'Settings…', accelerator: 'Cmd+,', click: send('settings') },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Task', accelerator: 'CmdOrCtrl+N', click: send('new-task') },
        { label: 'New Project Page', accelerator: 'Shift+CmdOrCtrl+N', click: send('new-page') },
        { type: 'separator' },
        { label: 'Data Backup (Export / Import)…', accelerator: 'Shift+CmdOrCtrl+E', click: send('data') },
        ...(isMac ? [] : [{ type: 'separator' }, { label: 'Settings…', accelerator: 'Ctrl+,', click: send('settings') }]),
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: (_, w) => (w || win) && (w || win).webContents.send('app-undo') },
        { label: 'Redo', accelerator: isMac ? 'Shift+Cmd+Z' : 'Ctrl+Y', click: (_, w) => (w || win) && (w || win).webContents.send('app-redo') },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'selectAll' },
        ...(isMac ? [{ type: 'separator' }, { label: 'Emoji & Symbols', click: () => app.showEmojiPanel() }] : []),
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Toggle Sidebar', accelerator: 'CmdOrCtrl+Shift+S', click: send('toggle-sidebar') },
        { label: 'Vacation Mode', accelerator: 'Alt+CmdOrCtrl+V', click: send('vacation') },
        {
          label: 'Appearance',
          submenu: [
            { label: 'Light', click: send('theme-light') },
            { label: 'Dark', click: send('theme-dark') },
            { label: 'Match System', click: send('theme-system') },
          ],
        },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Go',
      submenu: [go('Plan', 'agent', 1), go('Board', 'kanban', 2), go('Calendar', 'calendar', 3), go('Projects', 'projects', 4), go('Report', 'analytics', 5), go('Mind', 'wellbeing', 6)],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac
          ? [{ type: 'separator' }, { role: 'front' }, { type: 'separator' }, { role: 'window' }]
          : [{ role: 'close' }]),
      ],
    },
    {
      role: 'help',
      submenu: [
        { label: 'Tempo Guide', click: send('help') },
        { label: 'Install on Mac', click: send('install') },
      ],
    },
  ];

  try {
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  } catch (e) {
    // never let the menu stop the app from opening: fall back to the standard menu
    logStartupError('menu', e);
    try {
      Menu.setApplicationMenu(Menu.buildFromTemplate([...(isMac ? [{ role: 'appMenu' }] : []), { role: 'fileMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]));
    } catch (_) {}
  }
}

function createWindow() {
  const iconPath = path.join(__dirname, '../build/icon.png');
  
  if (process.platform === 'darwin' && app.dock) {
    try {
      app.dock.setIcon(iconPath);
    } catch (_) {
      // ignore
    }
  }

  const primaryDisplay = screen.getPrimaryDisplay();
  const wa = primaryDisplay.workArea;

  const width = Math.min(1280, Math.max(600, wa.width - 40));
  const height = Math.min(820, Math.max(400, wa.height - 40));
  const x = Math.round(wa.x + (wa.width - width) / 2);
  const y = Math.round(wa.y + (wa.height - height) / 2);

  const minWidth = Math.min(960, wa.width);
  const minHeight = Math.min(640, wa.height);

  const win = new BrowserWindow({
    width,
    height,
    x,
    y,
    minWidth,
    minHeight,
    title: 'Tempo',
    icon: iconPath,
    titleBarStyle: 'hiddenInset', // Sleek native Mac traffic light look
    trafficLightPosition: { x: 30, y: 12 }, // above the Tempo logo, aligned with the sidebar
    show: false, // Prevents off-screen flash before bounds check
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  const ensureInWorkArea = () => {
    if (win.isDestroyed()) return;
    const bounds = win.getBounds();
    const currentDisplay = screen.getDisplayMatching(bounds);
    const dwa = currentDisplay ? currentDisplay.workArea : wa;

    const isOutside =
      bounds.x < dwa.x ||
      bounds.y < dwa.y ||
      bounds.x + bounds.width > dwa.x + dwa.width ||
      bounds.y + bounds.height > dwa.y + dwa.height;

    if (isOutside) {
      const newWidth = Math.min(bounds.width, dwa.width - 40);
      const newHeight = Math.min(bounds.height, dwa.height - 40);
      const newX = Math.round(dwa.x + (dwa.width - newWidth) / 2);
      const newY = Math.round(dwa.y + (dwa.height - newHeight) / 2);
      win.setBounds({ x: newX, y: newY, width: newWidth, height: newHeight });
    }
  };

  win.on('enter-full-screen', () => { if (!win.isDestroyed()) win.webContents.send('app-fullscreen', true); });
  win.on('leave-full-screen', () => { if (!win.isDestroyed()) win.webContents.send('app-fullscreen', false); });
  win.webContents.on('did-finish-load', () => { if (!win.isDestroyed()) win.webContents.send('app-fullscreen', win.isFullScreen()); });
  win.once('ready-to-show', () => {
    ensureInWorkArea();
    win.show();
  });

  screen.on('display-metrics-changed', () => {
    ensureInWorkArea();
  });

  // Never open links inside the app window; open in system default browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('mailto:')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  try {
    createApplicationMenu(win);
  } catch (e) {
    logStartupError('createApplicationMenu', e);
  }

  // In production / packaged app, load the built dist/index.html
  const indexPath = path.join(__dirname, '../dist/index.html');
  win.loadFile(indexPath).catch(() => {
    // Fallback if testing against local dev server
    win.loadURL('http://localhost:3000');
  });
}

app.whenReady().then(() => {
  try {
    createWindow();
  } catch (e) {
    logStartupError('createWindow', e);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
