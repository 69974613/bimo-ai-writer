/* boot.js — 启动：载入本地数据、绑定全局事件、进入书架 */
(function (A) {
  'use strict';

  async function start() {
    // 先绑定事件、先把书架骨架画出来：IndexedDB 读取最多等 1.5s，期间整页不能点不动
    A.bindShelf();
    A.bindEditor();
    A.bindTools();
    A.fillProviderSelects();
    A.renderShelf();

    A.$$('#mainNav button').forEach(function (b) {
      b.onclick = function () { A.showView(b.dataset.view); };
    });
    A.$('.brand').onclick = function () { A.showView('shelf'); };
    A.$('.brand').onkeydown = function (e) { if (e.key === 'Enter') A.showView('shelf'); };
    A.el('btnTheme').onclick = function () { A.setTheme(A.state.theme === 'paper' ? 'dark' : 'paper'); };
    A.el('btnSettings').onclick = function () { A.settingsModal('models'); };

    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 's') {
        e.preventDefault();
        if (A.flushEditor) A.flushEditor();
        A.save(true); A.toast('已保存');
      }
    });
    // 任何没被接住的 Promise 失败都给用户一个可见提示，不静默吞掉
    window.addEventListener('unhandledrejection', function (e) {
      var msg = e.reason && e.reason.message ? e.reason.message : String(e.reason);
      A.toast('操作失败：' + msg.slice(0, 120), true);
      e.preventDefault();
    });

    await A.load();
    // 浅色主题已重做成明亮柔和版：把旧存的 dark 一次性切回明亮。
    // 标记写完后，用户之后手动切到深色仍会被正常记住，主题按钮功能不变。
    try {
      if (!localStorage.getItem('inkwell_light_v1')) {
        localStorage.setItem('inkwell_light_v1', '1');
        A.state.theme = 'paper';
      }
    } catch (e) { /* 隐私模式 / file:// 下忽略，按已存主题走 */ }
    A.setTheme(A.state.theme || 'paper');
    A.fillProviderSelects();
    // 输出框与对话区手动选中复制时只写纯文本并统一换行，避免粘回正文丢分段
    ['aiOutput', 'toolOutput', 'humOutput', 'rankOutput', 'chatLog', 'flowResults'].forEach(function (id) {
      if (A.bindPlainCopy) A.bindPlainCopy(A.el(id));
    });

    window.addEventListener('beforeunload', function () { if (A.flushEditor) A.flushEditor(); A.save(true); });

    // 窄屏把左右两栏改成抽屉，默认收起，正文才有可用宽度
    var lastNarrow = null;
    function syncNarrowLayout() {
      var narrow = window.innerWidth <= 900;
      if (narrow === lastNarrow) return;
      lastNarrow = narrow;
      var ft = A.el('fileTreePane'), toggle = A.el('btnFtToggle'), chat = A.el('chatPane');
      if (!ft || !toggle || !chat) return;
      ft.classList.toggle('collapsed', narrow);
      toggle.textContent = narrow ? '›' : '‹';
      chat.classList.remove('show');
      var ct = A.el('btnChatToggle'); if (ct) ct.classList.remove('on');
    }
    window.addEventListener('resize', syncNarrowLayout);
    syncNarrowLayout();

    A.showView('shelf');

    if (A.bindGatewayBanner) A.bindGatewayBanner();
    if (A.syncGatewayBanner) {
      A.syncGatewayBanner().then(function (ok) {
        if (ok) return;
        // 桌面版正在后台拉起网关：过几秒再探一次，避免横幅一直挂着
        setTimeout(function () { if (A.syncGatewayBanner) A.syncGatewayBanner(); }, 6000);
      });
    }

    // 启动不再自动弹新手引导，设置里可手动「重看新手向导」
    var configured = A.state.providers.some(function (p) { return !!p.apiKey; });
    if (!configured) {
      setTimeout(function () {
        A.toast('点右上角 ⚙ 填 Base URL / API Key / 模型名（任何 OpenAI 兼容服务都行）');
      }, 700);
    }
    if (A.autoCheckUpdate) A.autoCheckUpdate();

    if (location.protocol === 'file:') {
      setTimeout(function () {
        A.toast('当前是 file:// 打开：浏览器会限制本地存储与跨域模型调用，建议用桌面版或在目录里运行 python -m http.server 8080', true);
      }, 3600);
    }
  }

  start().catch(function (e) {
    document.body.innerHTML = '<div style="padding:40px;font:14px/1.8 sans-serif">启动失败：' +
      String(e && e.message ? e.message : e) + '<br>请尝试用本地静态服务器打开（例如在目录里运行 python -m http.server 8080）。</div>';
  });
})(window.App);
