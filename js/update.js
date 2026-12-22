/* update.js — 版本更新检查（零后端）
   更新源就是一个静态 JSON 文件，格式：
   { "version": "1.2.0", "url": "https://.../笔墨写作台-免安装版.zip", "notes": "本次更新内容" }
   放在任何能跨域访问的静态位置（GitHub Release 附件、对象存储、自己的网盘直链）即可。
   不配更新源时不会联网；检查失败只在手动检查时提示，自动检查静默。 */
window.App = window.App || {};
(function (A) {
  'use strict';

  var AUTO_CHECK_INTERVAL = 86400000;   // 自动检查每天最多一次

  function parseVer(v) {
    return String(v || '0').replace(/^v/i, '').split('.').map(function (x) {
      var n = parseInt(x, 10);
      return isNaN(n) ? 0 : n;
    });
  }
  // a > b 返回 true；只比前三段，忽略后缀
  A.versionNewer = function (a, b) {
    var x = parseVer(a), y = parseVer(b);
    for (var i = 0; i < 3; i++) {
      var xi = x[i] || 0, yi = y[i] || 0;
      if (xi !== yi) return xi > yi;
    }
    return false;
  };

  function updateUrl() {
    var s = (A.state && A.state.settings) || {};
    return (s.updateUrl || '').trim();
  }
  A.updateUrl = updateUrl;

  function fetchJson(url, ms) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms || 8000);
    return fetch(url, { signal: ctrl ? ctrl.signal : undefined, cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (j) { clearTimeout(timer); return j; })
      .catch(function (e) { clearTimeout(timer); throw e; });
  }

  function setStatus(msg) {
    var el = A.el('updStatus');
    if (el) el.textContent = msg;
  }

  // manual=true 时把结果说清楚；自动检查只在发现新版本时出声
  A.checkUpdate = function (manual) {
    var url = updateUrl();
    if (!url) {
      if (manual) {
        A.toast('还没有配置更新源：到「设置 → 说明」底部填一个版本 JSON 地址', true);
        setStatus('未配置更新源。新版本需要手动替换文件夹：先在旧版导出备份，再解压新版导入。');
      }
      return Promise.resolve({ ok: false, reason: 'no-url' });
    }
    setStatus('正在检查更新…');
    return fetchJson(url, 8000).then(function (j) {
      if (!j || !j.version) throw new Error('更新源没有 version 字段');
      var cur = A.VERSION || '0.0.0';
      var st = (A.state.settings = A.state.settings || {});
      st.updateCheckedAt = A.now();
      A.save();
      if (!A.versionNewer(j.version, cur)) {
        if (manual) { A.toast('已是最新版本（v' + cur + '）'); setStatus('已是最新版本 v' + cur + '，检查于 ' + A.fmtTime(A.now()) + '。'); }
        else setStatus('已是最新版本 v' + cur + '。');
        return { ok: true, newer: false, latest: j.version };
      }
      setStatus('发现新版本 v' + j.version + '（当前 v' + cur + '）。');
      showUpdateModal(j, cur);
      return { ok: true, newer: true, latest: j.version };
    }).catch(function (e) {
      var msg = String(e && e.message ? e.message : e);
      if (manual) {
        A.toast('检查更新失败：' + msg.slice(0, 80), true);
        setStatus('检查失败：' + msg.slice(0, 120) + '。确认地址可访问且允许跨域（CORS）。');
      }
      return { ok: false, reason: msg };
    });
  };

  function showUpdateModal(j, cur) {
    var notes = String(j.notes || '').slice(0, 1200);
    var html =
      '<div class="muted" style="margin-bottom:10px">当前 v' + A.esc(cur) + ' → 新版本 v' + A.esc(j.version) + '</div>' +
      (notes ? '<div class="field"><label>更新内容</label><textarea readonly style="min-height:110px">' + A.esc(notes) + '</textarea></div>' : '') +
      '<div class="muted" style="line-height:1.8">升级步骤：① 在当前版本「设置 → 数据备份」导出备份 JSON；② 下载并解压新版本到新文件夹；' +
      '③ 首次打开用「导入备份并覆盖」把数据带过去。旧文件夹确认无误后再删。</div>';
    A.modal({
      title: '发现新版本 v' + j.version,
      wide: true,
      html: html,
      buttons: [
        { label: '稍后', onClick: function (c) { c(); } },
        {
          label: '下载新版本', primary: true,
          onClick: function (c) {
            if (!j.url) { A.toast('更新源没有提供下载地址', true); return; }
            // 桌面版会把外部链接交给系统浏览器；浏览器版直接新标签打开
            var w = window.open(j.url, '_blank');
            if (!w) A.toast('浏览器拦截了新窗口，请手动复制下载地址：' + j.url, true);
            c();
          }
        }
      ]
    });
  }

  // 启动时自动检查：只在配了更新源、且距上次检查超过一天时跑；失败不出声
  A.autoCheckUpdate = function () {
    if (!updateUrl()) return;
    var st = (A.state && A.state.settings) || {};
    if (st.updateCheckedAt && A.now() - st.updateCheckedAt < AUTO_CHECK_INTERVAL) return;
    // 延后到界面空闲，别和启动时的网关探测抢带宽
    setTimeout(function () { A.checkUpdate(false); }, 4000);
  };
})(window.App);
