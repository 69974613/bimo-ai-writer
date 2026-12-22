// preload.js — 只暴露一个「保存文件」能力给渲染进程，其余 Electron API 全部隔离
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bimoSave', {
  // filename: 建议文件名；bytes: ArrayBuffer；返回 {ok, path, canceled}
  saveFile: (filename, bytes) => ipcRenderer.invoke('bimo:save-file', filename, bytes)
});
