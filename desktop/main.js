const { app, BrowserWindow, shell, Menu, dialog, ipcMain } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

// 渲染进程保存文件：Electron 下 <a download> + blob URL 会被取消并落成 UUID.tmp，
// 改由主进程弹原生保存框直接写盘，文件名与扩展名都可控。
ipcMain.handle('bimo:save-file', async (event, filename, bytes) => {
  try {
    const name = String(filename || '未命名').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
    const ext = path.extname(name).toLowerCase();
    const filters = [];
    if (ext === '.docx') filters.push({ name: 'Word 文档', extensions: ['docx'] });
    else if (ext === '.doc') filters.push({ name: 'Word 文档', extensions: ['doc'] });
    else if (ext === '.txt') filters.push({ name: '文本文件', extensions: ['txt'] });
    else if (ext === '.md') filters.push({ name: 'Markdown', extensions: ['md'] });
    else if (ext === '.json') filters.push({ name: 'JSON', extensions: ['json'] });
    filters.push({ name: '所有文件', extensions: ['*'] });
    const r = await dialog.showSaveDialog({
      title: '保存文件',
      defaultPath: path.join(app.getPath('downloads'), name),
      filters: filters
    });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    // 用户手输名字时补回原扩展名，避免存成无扩展名 / .tmp
    let target = r.filePath;
    if (ext && path.extname(target).toLowerCase() !== ext) target += ext;
    fs.writeFileSync(target, Buffer.from(bytes));
    return { ok: true, path: target };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
});

// 静态文件：开发时读上级目录；打包后读 resources/web（electron-builder extraResources）
const isPacked = app.isPackaged;
const WEB_ROOT = isPacked
  ? path.join(process.resourcesPath, 'web')
  : path.resolve(__dirname, '..');

// 品牌改名（墨稿写作台 → 笔墨写作台）：把旧 userData 迁到新名字下，避免已有作品/设置丢失
(function migrateUserData() {
  try {
    const cur = app.getPath('userData');
    if (fs.existsSync(cur)) return;
    const old = path.join(path.dirname(cur), '墨稿写作台');
    if (fs.existsSync(old)) fs.renameSync(old, cur);
  } catch (e) { /* 迁移失败不影响启动 */ }
})();

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8'
};

let server = null;
let baseUrl = '';

// 本地免费网关：只探测，不自动拉起。
// 之前会自动 spawn start-gateway.bat，导致网关窗口关了又自己弹出来；
// 现在是否启动完全由用户决定，界面上有常驻横幅提示手动启动。
const GATEWAY_PORT = 18900;
const STATIC_PORT = 18901; // 本地静态服务固定端口，保证 localStorage/IndexedDB 的 origin 稳定

function probeGateway(timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => { if (!settled) { settled = true; resolve(ok); } };
    const req = http.get({ host: '127.0.0.1', port: GATEWAY_PORT, path: '/v1/models', timeout: timeoutMs || 1500 }, (res) => {
      res.resume();
      done(true);            // 任何响应都算活着（可能因缺 Key 返回 401）
    });
    req.on('timeout', () => { req.destroy(); done(false); });
    req.on('error', () => done(false));
  });
}

async function ensureGateway() {
  return (await probeGateway()) ? 'running' : 'stopped';
}

function startServer() {
  return new Promise((resolve, reject) => {
    server = http.createServer((req, res) => {
      let p;
      try { p = decodeURIComponent((req.url || '/').split('?')[0]); }
      catch (e) { res.writeHead(400); return res.end('bad request'); }
      if (p === '/') p = '/index.html';
      const file = path.resolve(WEB_ROOT, '.' + path.posix.normalize('/' + p.replace(/\\/g, '/')));
      const rel = path.relative(WEB_ROOT, file);
      if (rel.startsWith('..') || path.isAbsolute(rel)) { res.writeHead(403); return res.end('forbidden'); }
      fs.readFile(file, (err, buf) => {
        if (err) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('404'); }
        res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-cache' });
        res.end(buf);
      });
    });
    // 固定端口：localStorage / IndexedDB 按 origin（含端口）隔离，
    // 随机端口会让每次启动都读不到上次的作品、Key 和对话。
    const bind = (port) => {
      server.listen(port, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}/`;
        resolve(baseUrl);
      });
    };
    server.once('error', (e) => {
      if (e.code !== 'EADDRINUSE') { reject(e); return; }
      // 端口被占用时退让：仍能启动，但 origin 变了会读不到旧数据，明确告知
      server.removeAllListeners('error');
      server.on('error', reject);
      bind(0);
      dialog.showErrorBox('端口被占用',
        STATIC_PORT + ' 已被别的程序占用，笔墨暂时改用随机端口。\n' +
        '这会导致本机保存的作品 / Key / 对话读不出来。\n' +
        '请关掉占用该端口的程序后重新启动笔墨。');
    });
    bind(STATIC_PORT);
  });
}

// 单实例：重复双击时聚焦已有窗口，不重复起服务
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
  });

  app.whenReady().then(async () => {
    // 网关只探测不拉起，不阻塞窗口；前端横幅会自己再探
    ensureGateway().catch(() => {});
    try { await startServer(); }
    catch (e) {
      dialog.showErrorBox('笔墨启动失败', '本地静态服务启动失败：' + (e && e.message ? e.message : e));
      app.quit();
      return;
    }
    Menu.setApplicationMenu(null);
    const win = new BrowserWindow({
      width: 1440, height: 900, minWidth: 960, minHeight: 600,
      title: '笔墨 Bimo · AI 写作台',
      icon: path.join(__dirname, 'icon.ico'),
      backgroundColor: '#f4f1ea',
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false,
        preload: path.join(__dirname, 'preload.js') }
    });
    // 静态资源缺失或端口异常时给可见错误页，而不是空白窗口
    win.webContents.on('did-fail-load', function (evt, code, desc) {
      if (code === -3) return; // 导航被主动取消，不算失败
      win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
        '<h2>页面加载失败</h2><p>' + desc + '</p><p>请检查安装目录 resources/web 是否完整。</p>'));
    });
    win.loadURL(baseUrl);

    // 外部链接用系统浏览器打开，不在应用内跳转；同源页面（如自测页 tests.html）允许开新窗口
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith(baseUrl)) return { action: 'allow' };
      if (url.startsWith('http')) shell.openExternal(url);
      return { action: 'deny' };
    });

    win.on('closed', () => { if (server) server.close(); });
  });

  app.on('window-all-closed', () => { if (server) server.close(); app.quit(); });
}
