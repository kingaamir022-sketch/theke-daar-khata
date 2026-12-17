// Theke Daar Khata — Windows desktop app (Electron).
// Loads the bundled web app (dist/) from disk so it works fully offline.
// Data (IndexedDB/localStorage) persists in the app's userData folder.
const { app, BrowserWindow, shell, session } = require('electron');
const path = require('path');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  let win = null;

  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  function createWindow() {
    win = new BrowserWindow({
      width: 1180,
      height: 820,
      minWidth: 380,
      minHeight: 600,
      title: 'Theke Daar Khata',
      autoHideMenuBar: true,
      backgroundColor: '#063F38',
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false },
    });

    // Koi permission (camera/mic/location) kabhi nahi — app ko zaroorat hi nahi.
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    session.defaultSession.setPermissionCheckHandler(() => false);

    // External links (WhatsApp wa.me, tel:, etc.) open in the default browser/app.
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^(https?:|tel:|mailto:)/.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (event, url) => {
      if (!url.startsWith('file://')) {
        event.preventDefault();
        if (/^(https?:|tel:|mailto:)/.test(url)) shell.openExternal(url);
      }
    });

    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
    win.on('closed', () => { win = null; });
  }

  app.whenReady().then(() => {
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
