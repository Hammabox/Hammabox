const { contextBridge, ipcRenderer } = require('electron')
if (process.platform === 'win32')
  contextBridge.exposeInMainWorld('cabinet', { scanner: () => ipcRenderer.invoke('scanner') })
