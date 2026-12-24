const { contextBridge, ipcRenderer } = require('electron')

const flag = (name) => {
  const hit = process.argv.find((arg) => arg.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : ''
}

contextBridge.exposeInMainWorld('findthem', {
  platform: process.platform,
  version: flag('findthem-version'),
  getConfig: () => ipcRenderer.invoke('findthem:config'),
  setToken: (token) => ipcRenderer.invoke('findthem:set-token', token),
  clearToken: () => ipcRenderer.invoke('findthem:clear-token'),
  setApiBase: (url) => ipcRenderer.invoke('findthem:set-api-base', url),
  setPlacesKey: (key) => ipcRenderer.invoke('findthem:set-places-key', key),
  scrapeMaps: (payload) => ipcRenderer.invoke('findthem:scrape-maps', payload),
  placeDetails: (payload) => ipcRenderer.invoke('findthem:place-details', payload),
  placesSearch: (payload) => ipcRenderer.invoke('findthem:places-search', payload),
  quit: () => ipcRenderer.invoke('findthem:quit'),
  updateCheck: () => ipcRenderer.invoke('findthem:update-check'),
  updateInstall: (payload) => ipcRenderer.invoke('findthem:update-install', payload),
  onUpdateProgress: (callback) => {
    const handler = (_event, percent) => callback(percent)
    ipcRenderer.on('findthem:update-progress', handler)
    return () => ipcRenderer.removeListener('findthem:update-progress', handler)
  },
})
