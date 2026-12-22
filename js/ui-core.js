/* ui-core.js — 主题、视图切换、BYOK 设置、通用 AI 执行器 */
window.App = window.App || {};
(function (A) {
  'use strict';

  A.onView = A.onView || {};
  A.currentView = 'shelf';
  var PROVIDER_SELECT_IDS = ['quickProvider', 'providerSelect', 'flowProvider', 'humProvider', 'rankProvider'];

  A.setTheme = function (t) {
    A.state.theme = t || 'paper';
    document.body.setAttribute('data-theme', A.state.theme);
    A.save();
  };

  A.showView = function (name) {
    if (A.currentView === 'editor' && name !== 'editor' && A.stopAutoWrite) A.stopAutoWrite();
    A.currentView = name;
    ['shelf', 'toolbox', 'flow', 'humanize', 'rank'].forEach(function (v) {
      var el = A.el('view' + v.charAt(0).toUpperCase() + v.slice(1));
      if (el) el.hidden = (v !== name);
    });
    var ed = A.el('viewEditor');
    if (ed) ed.hidden = (name !== 'editor');
    A.$$('#mainNav button').forEach(function (b) { b.classList.toggle('active', b.dataset.view === name); });
    if (A.onView[name]) A.onView[name]();
  };

  A.fillProviderSelects = function () {
    PROVIDER_SELECT_IDS.forEach(function (id) {
      var sel = A.el(id);
      if (!sel) return;
      var cur = A.state.activeProviderId;
      sel.innerHTML = A.state.providers.map(function (p) {
        var flag = p.apiKey ? '' : ' · 未填 Key';
        return '<option value="' + A.esc(p.id) + '"' + (p.id === cur ? ' selected' : '') + '>' +
          A.esc(p.name + (p.model ? ' / ' + p.model : '') + flag) + '</option>';
      }).join('') || '<option value="">（尚未配置模型）</option>';
      if (sel.dataset.bound) return;
      sel.dataset.bound = '1';
      sel.addEventListener('change', function () {
        A.state.activeProviderId = sel.value;
        A.save();
        A.fillProviderSelects();
        A.syncModelLabels();
        if (A.syncGatewayBanner) A.syncGatewayBanner();
      });
    });
    A.syncModelLabels();
  };

  A.syncModelLabels = function () {
    var p = A.activeProvider();
    var label = p ? p.name + (p.model ? ' · ' + p.model : ' · 未设模型') : '未配置模型';
    var n = A.el('chatModelName'); if (n) n.textContent = label;
    var s = A.el('saveState');
    if (s && !/保存中|已保存|保存失败/.test(s.textContent)) s.textContent = '本地已就绪';
  };

  A.ensureProvider = function () {
    var p = A.activeProvider();
    if (!p || !p.model || (!p.apiKey && !/127\.0\.0\.1|localhost/.test(p.baseUrl || ''))) {
      A.toast('请先配置 Base URL / API Key / 模型名', true);
      A.settingsModal('models');
      return false;
    }
    return true;
  };

  /* ---------- 关联资料 ---------- */
  A.getContextRefs = function () {
    var b = A.activeBook();
    if (!b) return [];
    var list = (b.refs || []).map(function (id) { return b.docs.find(function (d) { return d.id === id; }); })
      .filter(Boolean).map(function (d) { return { title: d.title, content: d.content, id: d.id }; });

    // 长篇上下文记忆：开启后自动带上前 N 章的概要 + 结尾，省去每章手动 @关联
    var st = A.state.settings;
    if (st.autoContext) {
      var n = Math.max(1, Math.min(8, Number(st.autoContextN) || 2));
      var curId = A.state.activeDocId;
      var chapters = b.docs.filter(function (d) { return d.type === 'chapter' && d.content && d.content.trim(); });
      var idx = -1;
      for (var i = 0; i < chapters.length; i++) { if (chapters[i].id === curId) { idx = i; break; } }
      var pool = idx >= 0 ? chapters.slice(Math.max(0, idx - n), idx) : chapters.slice(-n);
      var seen = {};
      list.forEach(function (r) { if (r.id) seen[r.id] = 1; });
      pool.forEach(function (d) {
        if (seen[d.id]) return;
        var piece = (d.summary ? '概要：' + d.summary + '\n' : '') +
          '正文结尾节选：\n' + d.content.slice(-600);
        list.push({ title: '前情·' + d.title, content: piece, id: d.id, auto: true });
      });
    }
    return list;
  };

  A.refPicker = function () {
    var b = A.activeBook();
    if (!b) { A.toast('请先打开一部作品', true); return; }
    var html = '<div class="muted" style="margin-bottom:8px">勾选的内容会随每次请求一起发给模型。</div>';
    html += b.docs.map(function (d) {
      return '<div class="ref-item"><input type="checkbox" data-ref="' + d.id + '"' +
        ((b.refs || []).indexOf(d.id) >= 0 ? ' checked' : '') + '><span>' + A.esc(d.title) + '</span>' +
        '<span class="rmeta grow">' + A.chars(d.content) + ' 字 · ' + A.esc(typeName(d.type)) + '</span></div>';
    }).join('') || '<div class="muted">这部作品还没有文档。</div>';
    A.modal({
      title: '@关联内容',
      html: html,
      buttons: [
        { label: '取消', onClick: function (c) { c(); } },
        { label: '确定', primary: true, onClick: function (c, root) {
          b.refs = A.$$('[data-ref]:checked', root).map(function (i) { return i.dataset.ref; });
          c(); A.save();
          if (A.onRefsChanged) A.onRefsChanged();
        } }
      ]
    });
  };

  function typeName(t) {
    return { setting: '设定', character: '角色', knowledge: '知识库', outline: '大纲', chapter: '章节', note: '笔记' }[t] || '文档';
  }
  A.typeName = typeName;

  /* ---------- 通用 AI 执行器 ---------- */
  // 按「触发按钮」上锁：同一个按钮防连点，不同视图可以并发，各自停各自的
  var busyButtons = typeof WeakSet === 'function' ? new WeakSet() : null;
  A.runAI = async function (o) {
    if (!A.ensureProvider()) return null;
    var out = o.outputEl || A.el('aiOutput');
    var status = o.statusEl || A.el('outStatus');
    var send = o.sendBtn || A.el('btnSend');
    var stop = o.stopBtn || A.el('btnStop');
    var provider = A.provider(o.providerId) || A.activeProvider();
    var stream = o.stream != null ? o.stream : A.state.settings.stream;
    var prevStopHandler = stop ? stop.onclick : null;
    if (busyButtons && send && busyButtons.has(send)) {
      A.toast('这个位置正在生成中，请先停止或等它结束', true);
      return null;
    }
    if (busyButtons && send) busyButtons.add(send);

    var messages = A.llm.buildMessages({
      system: o.system, refs: o.refs || A.getContextRefs(), history: o.history || [],
      prompt: o.prompt || '', text: o.text || '', maxContextChars: o.maxContextChars
    });
    // 每次执行自带一个 signal：即使请求还没发出就点了停止，也不会误伤其它视图
    var mySignal = new AbortController();

    if (out) out.textContent = '';
    if (status) status.textContent = '请求中… · 上下文 ' + A.llm.messagesChars(messages) + ' 字';
    if (send) send.disabled = true;
    if (stop) stop.disabled = false;
    var onStop = function () {
      mySignal.abort();
      if (status) status.textContent = '已停止';
    };
    if (stop) stop.onclick = onStop;

    var full = '';
    try {
      var r = await A.llm.chat({
        provider: provider, messages: messages, signal: mySignal.signal,
        temperature: o.temperature, maxTokens: o.maxTokens, stream: stream,
        onRetry: function (n, wait, msg) {
          if (status) status.textContent = '触发限流，' + (wait / 1000) + ' 秒后重试（' + n + '/3）…';
          if (o.onRetry) o.onRetry(n, wait, msg);
        },
        onDelta: function (piece, acc) {
          full = acc;
          if (out) { out.textContent = full; out.scrollTop = out.scrollHeight; }
          if (o.onDelta) o.onDelta(piece, full);
        }
      });
      // 用户点了「停止」：半成品留在输出区，但不能当作成功结果去写摘要 / 聊天记录
      if (r && r.aborted) {
        if (status) status.textContent = '已停止';
        if (out && r.content) out.textContent = r.content;
        if (o.onAborted) o.onAborted(r.content || '');
        return null;
      }
      full = r.content || '';
      if (out) out.textContent = full;
      // 模型只吐思考没给正文时，必须先于通用空内容判断给出明确提示
      if (!full.trim() && r.reasoning) {
        var thinkMsg = '模型只返回了思考过程、没有正文（思考已过滤）。建议调大「最大 Token」，或在模型高级设置里将思考模式改为「始终关闭思考」再试。';
        if (status) status.textContent = '失败 · 只返回思考';
        A.toast(thinkMsg, true);
        if (out) out.textContent = '【调用失败】\n' + thinkMsg;
        if (o.onError) o.onError(thinkMsg);
        return null;
      }
      if (!full.trim()) {
        var emptyMsg = '模型返回空内容：检查模型名、流式开关，或端点是否返回标准 SSE / chat.completions 格式';
        if (status) status.textContent = '失败';
        A.toast(emptyMsg, true);
        if (out) out.textContent = '【调用失败】\n' + emptyMsg;
        if (o.onError) o.onError(emptyMsg);
        return null;
      }
      var thinkNote = r.reasoning ? ' · 已过滤思考' : '';
      var cutNote = r.finishReason === 'length' ? ' · ⚠ 达到最大 Token 被截断' : '';
      if (status) status.textContent = '完成 · ' + A.chars(full) + ' 字' + thinkNote + cutNote;
      if (r.finishReason === 'length') {
        A.toast('正文因达到最大 Token 上限被截断，可在设置调大「最大 Token」或关闭思考模式', true);
      }
      if (o.onDone) o.onDone(full);
      return full;
    } catch (e) {
      var msg = e && e.message ? e.message : String(e);
      if (/abort|Abort/i.test(msg) && !full) {
        if (status) status.textContent = '已停止';
      } else {
        if (status) status.textContent = '失败';
        A.toast(msg.length > 220 ? msg.slice(0, 220) + '…' : msg, true);
        if (out && !full) out.textContent = '【调用失败】\n' + msg;
      }
      if (o.onError) o.onError(msg);
      return full || null;
    } finally {
      if (busyButtons && send) busyButtons.delete(send);
      if (send) send.disabled = false;
      if (stop) { stop.disabled = true; stop.onclick = prevStopHandler; }
    }
  };

  /* ---------- 设置：模型配置 ---------- */
  A.settingsModal = function (tab) {
    var tab0 = tab || 'models';
    var m = A.modal({
      title: '设置 · 模型与本地数据', wide: true,
      html: '<div class="seg-tabs" id="setTabs">' +
        '<button data-t="models" class="' + (tab0 === 'models' ? 'active' : '') + '">模型配置（BYOK）</button>' +
        '<button data-t="params" class="' + (tab0 === 'params' ? 'active' : '') + '">生成参数</button>' +
        '<button data-t="data" class="' + (tab0 === 'data' ? 'active' : '') + '">数据备份</button>' +
        '<button data-t="about" class="' + (tab0 === 'about' ? 'active' : '') + '">说明</button>' +
        '</div><div id="setBody"></div>',
      buttons: [{ label: '关闭', onClick: function (c) { c(); } }]
    });
    var body = A.el('setBody');
    function render(t) {
      A.$$('#setTabs button').forEach(function (b) { b.classList.toggle('active', b.dataset.t === t); });
      if (t === 'models') renderModels(body);
      else if (t === 'params') renderParams(body);
      else if (t === 'data') renderData(body);
      else renderAbout(body);
    }
    A.$$('#setTabs button', m.root).forEach(function (b) { b.onclick = function () { render(b.dataset.t); }; });
    // 说明页里的「重看新手向导」「检查更新」是跨 tab 的动作，统一在这里代理，避免每个 tab 各绑一遍
    body.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.id) return;
      if (t.id === 'btnOnboard') {
        m.close();
        if (A.reopenOnboard) A.reopenOnboard(); else A.toast('向导模块未加载', true);
      } else if (t.id === 'btnCheckUpdate') {
        if (A.checkUpdate) A.checkUpdate(true); else A.toast('当前版本没有更新检查', true);
      } else if (t.id === 'btnSelfTest') {
        // 自测页与主程序同源，桌面版允许开新窗口；浏览器版直接新标签打开
        var w = window.open('tests.html', '_blank');
        if (!w) A.toast('浏览器拦截了新窗口，请手动打开 tests.html', true);
      } else if (t.id === 'btnSaveUpdate') {
        var inp = A.el('setUpdateUrl');
        var v = inp ? inp.value.trim() : '';
        if (v && !/^https?:\/\//i.test(v)) { A.toast('更新源必须以 http:// 或 https:// 开头', true); return; }
        A.state.settings = A.state.settings || {};
        A.state.settings.updateUrl = v;
        A.state.settings.updateCheckedAt = 0;
        A.save(true);
        A.toast(v ? '更新源已保存，点「检查更新」立即验证' : '更新源已清空，不会再联网检查');
      }
    });
    render(tab0);
    return m;
  };

  function renderModels(body) {
    body.innerHTML =
      '<div class="muted" style="margin-bottom:10px">填 Base URL、API Key、模型名三样即可（OpenAI 兼容的 <code>/chat/completions</code>）。<b>多数官方端点不允许浏览器直连</b>，跨域失败请改填本地反代地址，详见「说明」页。</div>' +
      '<div id="ofmStatus" class="ofm-status"><span class="dot" id="ofmDot"></span><span id="ofmText">正在探测本地免费网关…</span><button class="link" id="ofmHelp">启动 / 排障指引</button></div>' +
      '<div id="provRows">' + A.state.providers.map(function (p) {
        var active = p.id === A.state.activeProviderId;
        return '<div class="provider-row ' + (active ? 'active' : '') + '" data-p="' + A.esc(p.id) + '">' +
          '<div class="grow" style="min-width:0"><div class="pname">' + A.esc(p.name) + (active ? ' <span class="badge">当前</span>' : '') + '</div>' +
          '<div class="pmeta">' + A.esc(p.baseUrl) + ' · ' + A.esc(p.model || '未设模型') + ' · ' + (p.apiKey ? 'Key 已填' : '未填 Key') + '</div></div>' +
          '<button class="mini" data-act="use">启用</button><button class="mini" data-act="edit">编辑</button>' +
          '<button class="mini" data-act="test">测试</button><button class="mini" data-act="del">删除</button></div>';
      }).join('') + '</div>' +
      '<div class="row"><button id="btnAddProvider" class="primary">＋ 新增模型配置</button><span class="grow"></span><span class="muted">Key 只保存在本机浏览器，不会发到除你填的端点以外的任何地方。</span></div>';
    A.$$('.provider-row', body).forEach(function (row) {
      var p = A.state.providers.find(function (x) { return x.id === row.dataset.p; });
      A.$$('[data-act]', row).forEach(function (b) {
        b.onclick = async function () {
          var act = b.dataset.act;
          if (act === 'use') { A.state.activeProviderId = p.id; A.save(); A.fillProviderSelects(); renderModels(body); if (A.syncGatewayBanner) A.syncGatewayBanner(); A.toast('已切换到 ' + p.name); }
          else if (act === 'edit') { A.providerEditor(p.id, function () { renderModels(body); }); }
          else if (act === 'test') {
            b.disabled = true; b.textContent = '测试中';
            var r = await A.llm.test(p);
            b.disabled = false; b.textContent = '测试';
            A.modal({ title: r.ok ? '连接成功' : '连接失败', html: '<div style="font-size:13px;line-height:1.8;white-space:pre-wrap">' +
              A.esc(r.ok ? '耗时 ' + r.ms + ' ms，模型回复：' + r.sample + '\n\n地址：' + A.endpoint(p.baseUrl) : r.message) + '</div>' });
          } else if (act === 'del') {
            if (A.state.providers.length <= 1) { A.toast('至少保留一个配置', true); return; }
            if (await A.confirm('删除配置「' + p.name + '」？')) {
              A.state.providers = A.state.providers.filter(function (x) { return x.id !== p.id; });
              if (A.state.activeProviderId === p.id) A.state.activeProviderId = A.state.providers[0].id;
              A.save(); A.fillProviderSelects(); renderModels(body);
            }
          }
        };
      });
    });
    A.el('btnAddProvider').onclick = function () { A.providerEditor(null, function () { renderModels(body); }); };
    var ofmHelp = A.el('ofmHelp');
    if (ofmHelp) ofmHelp.onclick = function () { render('about'); };
    A.checkOfmStatus();
  }

  // 探测本地免费网关（Our Free Model）可达性，刷新状态指示灯
  A.checkOfmStatus = function () {
    var dot = A.el('ofmDot'), txt = A.el('ofmText');
    if (!dot || !txt) return;
    A.probeGateway(2500).then(function (ok) {
      dot.className = 'dot ' + (ok ? 'green' : 'red');
      txt.textContent = ok
        ? '本地免费网关运行中（127.0.0.1:18900）'
        : '本地免费网关未启动 — 运行 start-gateway.bat 后可用';
    });
  };

  /* ---------- 本地网关探测 + 常驻横幅 ---------- */
  var GW_RE = /^(https?:\/\/)?(127\.0\.0\.1|localhost):18900(\/|$)/i;
  A.isGatewayProvider = function (p) { return !!(p && GW_RE.test(String(p.baseUrl || ''))); };
  // 只要有响应就算“活着”：网关可能对 /v1/models 要鉴权返回 401，那也说明进程在跑
  A.probeGateway = function (ms) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, ms || 2500);
    return fetch('http://127.0.0.1:18900/v1/models', { signal: ctrl.signal, cache: 'no-store' })
      .then(function () { clearTimeout(timer); return true; })
      .catch(function () { clearTimeout(timer); return false; });
  };

  var bannerDismissed = false;
  A.gatewayUp = null;
  // 只有「当前模型就是网关」且不可达时才提示；用别的模型时不制造噪音
  A.syncGatewayBanner = function () {
    var bar = A.el('gwBanner');
    if (!bar) return Promise.resolve(false);
    if (bannerDismissed || !A.isGatewayProvider(A.activeProvider())) {
      bar.hidden = true;
      return Promise.resolve(false);
    }
    return A.probeGateway(2000).then(function (ok) {
      A.gatewayUp = ok;
      if (bannerDismissed || !A.isGatewayProvider(A.activeProvider())) { bar.hidden = true; return ok; }
      bar.hidden = ok;
      return ok;
    });
  };
  A.bindGatewayBanner = function () {
    var retry = A.el('btnGwRetry'), help = A.el('btnGwHelp'), close = A.el('btnGwClose');
    if (retry) retry.onclick = function () {
      retry.disabled = true;
      A.syncGatewayBanner().then(function (ok) {
        retry.disabled = false;
        A.toast(ok ? '网关已恢复，可以正常生成' : '网关仍未启动：双击 start-gateway.bat 后再点一次', !ok);
      });
    };
    if (help) help.onclick = function () { A.settingsModal('about'); };
    if (close) close.onclick = function () { bannerDismissed = true; A.el('gwBanner').hidden = true; };
  };

  function renderParams(body) {
    var s = A.state.settings;
    body.innerHTML =
      '<div class="field"><label>默认温度</label><input id="setTemp" type="number" min="0" max="2" step="0.1" value="' + s.temperature + '"></div>' +
      '<div class="field"><label>默认最大 Token</label><input id="setMax" type="number" min="256" max="128000" step="256" value="' + s.maxTokens + '"></div>' +
      '<div class="field"><label>上下文预算（字）</label><input id="setCtx" type="number" min="2000" max="200000" step="1000" value="' + (s.maxContextChars || 24000) + '"></div>' +
      '<div class="muted" style="margin:-4px 0 8px 109px">一次请求发送的文字上限。超限时依次丢旧对话、裁关联资料，最后裁本轮正文。上下文窗口小就调低。</div>' +
      '<div class="field"><label>长篇上下文记忆</label><input id="setAutoCtx" type="checkbox" ' + (s.autoContext ? 'checked' : '') + '></div>' +
      '<div class="field"><label>自动带前 N 章</label><input id="setAutoCtxN" type="number" min="1" max="8" step="1" value="' + (s.autoContextN || 2) + '"></div>' +
      '<div class="muted" style="margin:-4px 0 8px 109px">开启后每次生成自动附带前 N 章的概要与结尾节选，不必手动 @关联。章节多时建议 2–3。</div>' +
      '<div class="field"><label>流式输出</label><input id="setStream" type="checkbox" ' + (s.stream ? 'checked' : '') + '></div>' +
      '<div class="field"><label>首行缩进</label><input id="setIndent" type="checkbox" ' + (s.indent ? 'checked' : '') + '></div>' +
      '<div class="field"><label>系统提示词</label><textarea id="setSystem" style="min-height:120px">' + A.esc(s.systemPrompt) + '</textarea></div>' +
      '<div class="row"><button id="btnSaveParams" class="primary">保存参数</button></div>';
    A.el('btnSaveParams').onclick = function () {
      s.temperature = Number(A.el('setTemp').value) || 0.8;
      s.maxTokens = Number(A.el('setMax').value) || 8000;
      s.maxContextChars = Math.max(2000, Number(A.el('setCtx').value) || 24000);
      s.autoContext = A.el('setAutoCtx').checked;
      s.autoContextN = Math.max(1, Math.min(8, Number(A.el('setAutoCtxN').value) || 2));
      s.stream = A.el('setStream').checked;
      s.indent = A.el('setIndent').checked;
      s.systemPrompt = A.el('setSystem').value;
      var cb = A.el('optIndent'); if (cb) cb.checked = s.indent;
      var ed = A.el('editor'); if (ed) ed.classList.toggle('indent', s.indent);
      A.save(true); A.toast('参数已保存');
    };
  }

  function renderData(body) {
    body.innerHTML =
      '<div class="muted" style="margin-bottom:12px">所有作品、章节、对话、模型配置都存在本机。换电脑或清浏览器数据前务必导出备份。<b>默认不导出 API Key</b>；若勾选包含，请把备份当密码文件保管，别随手转发。</div>' +
      '<div class="row"><button id="btnBakOut" class="primary">导出备份 JSON</button>' +
      '<label class="chk"><input type="checkbox" id="bakIncludeKeys"> 备份里包含 API Key</label>' +
      '<button id="btnBakIn" class="tb">导入备份并覆盖</button>' +
      '<button id="btnReset" class="tb" style="color:var(--warn)">清空全部本地数据</button></div>' +
      '<div class="row"><span class="muted">当前：' + A.state.books.length + ' 部作品 · ' +
      A.state.books.reduce(function (n, b) { return n + b.docs.length; }, 0) + ' 个文档 · ' +
      A.state.providers.length + ' 个模型配置</span></div>' +
      '<div class="row"><span class="muted" id="bakLastInfo"></span></div>';
    A.el('btnBakOut').onclick = async function () {
      var cb = A.el('bakIncludeKeys');
      var ok = await A.exportBackup(!!(cb && cb.checked));
      if (!ok) return;
      A.toast(cb && cb.checked ? '已导出（含 API Key，请妥善保管）' : '已导出（不含 API Key）');
      renderBakLast();
      if (A.renderBackupBar) A.renderBackupBar();
    };
    function renderBakLast() {
      var el = A.el('bakLastInfo');
      if (!el || !A.backupStatus) return;
      var st = A.backupStatus();
      el.textContent = st.lastAt
        ? '上次备份：' + A.fmtTime(st.lastAt) + (st.due ? '（已超过 7 天，建议再导一份）' : '')
        : '还没有备份过。作品只存在本机，清理浏览器数据或磁盘故障都会丢失。';
    }
    renderBakLast();
    A.el('btnBakIn').onclick = async function () {
      var files = await A.pickFiles('.json,application/json', false);
      if (!files.length) return;
      try {
        var txt = await A.readText(files[0]);
        if (await A.confirm('导入会覆盖当前全部本地数据，确定继续？')) {
          A.importBackup(txt); A.toast('导入成功，即将刷新'); setTimeout(function () { location.reload(); }, 600);
        }
      } catch (e) { A.toast('导入失败：' + e.message, true); }
    };
    A.el('btnReset').onclick = async function () {
      if (await A.confirm('将清空全部作品、对话和 API Key，且无法撤销。确定？')) {
        try { localStorage.removeItem('inkwell.state.v1'); } catch (e) { /* noop */ }
        A.importBackup(JSON.stringify({ books: [], providers: [], groups: [], rankSources: [] }));
        setTimeout(function () { location.reload(); }, 400);
      }
    };
  }

  function renderAbout(body) {
    body.innerHTML =
      '<div style="font-size:13px;line-height:1.9">' +
      '<p><b>版本</b><br>笔墨 Bimo v' + A.esc(A.VERSION || '1.0.0') + ' · 零后端 BYOK · 数据全部存本机。' +
      '更新：填「更新源」后点「检查更新」；不填就手动导备份再导入。</p>' +
      '<p><b>模型怎么接</b><br>填 Base URL + API Key + 模型名即可，不绑定厂商。常用地址（新增配置时「厂商预设」可一键填充）：DeepSeek <code>https://api.deepseek.com/v1</code>、通义千问 <code>https://dashscope.aliyuncs.com/compatible-mode/v1</code>、豆包 <code>https://ark.cn-beijing.volces.com/api/v3</code>、OpenAI <code>https://api.openai.com/v1</code>、Ollama <code>http://127.0.0.1:11434/v1</code>。这几家新用户有免费额度。要的是<b>官方 API Key</b>，不是网页版登录——网页版有反爬，前端直连会被浏览器拦死。</p>' +
      '<p><b>浏览器直连的限制</b><br>报「Failed to fetch / CORS」时，把本地反代（one-api / new-api / 自建代理）地址填进 Base URL；本地服务注意 http/https 别混用。</p>' +
      '<p><b>数据在哪</b><br>IndexedDB 优先（正文按章节分片），localStorage 兜底；Key 与正文只发往你填的端点。清浏览器数据会一并清掉，请定期导出备份。</p>' +
      '<p><b>浏览器版 ↔ 桌面版数据迁移</b><br>两版数据互相独立，首次打开桌面版是空书架。迁移：旧版「设置 → 数据 → 导出备份 JSON」，新版「导入备份并覆盖」选这个文件。默认不含 Key，导入后重填一次。</p>' +
      '<p><b>没有实现的部分</b><br>实时榜单采集、创作者市场、会员积分、多用户与云同步需要服务端，当前版本不含。导出为标准 .docx（命名样式、页脚页码、全书附目录），不含出版级模板（封面、页眉、分栏）。</p>' +
      '<p><b>零成本本地网关（Our Free Model）</b><br>本机跑着本地免费网关时，新增配置选「本地免费网关 Our Free Model」，它在 <code>http://127.0.0.1:18900/v1</code> 提供免费模型（模型名带 <code>-free</code>）。<b>手动启动</b>：运行网关目录中的 <code>start-gateway.bat</code>，窗口开着网关才在。Key 在 <code>%USERPROFILE%\\.our-free-model\\settings.json</code> 的 <code>forwardKey</code> 字段（形如 <code>ofm-...</code>）；默认模型 <code>combo:recommended-free</code> 会自动挑可用车道。</p>' +
      '</div>' +
      '<div class="row" style="margin-top:14px">' +
      '<button id="btnOnboard" class="tb">重看新手向导</button>' +
      '<button id="btnSelfTest" class="tb">打开自测页</button>' +
      '<button id="btnCheckUpdate" class="tb">检查更新</button>' +
      '<span class="muted" id="updStatus">向导可重新配置模型来源；自测页跑纯逻辑断言，不联网不改数据。</span>' +
      '</div>' +
      '<div class="field" style="margin-top:12px"><label>更新源</label><input id="setUpdateUrl" placeholder="https://example.com/bimo-latest.json（留空则不联网检查）" value="' + A.esc((A.state.settings && A.state.settings.updateUrl) || '') + '"></div>' +
      '<div class="muted" style="margin:-4px 0 8px 109px">更新源是一个静态 JSON：<code>{"version":"1.2.0","url":"https://.../笔墨写作台-免安装版.zip","notes":"更新内容"}</code>。' +
      '放在任何允许跨域（CORS）的静态位置都行。<b>不填就完全不联网</b>，自动检查每天最多一次。</div>' +
      '<div class="row"><button id="btnSaveUpdate" class="tb">保存更新源</button></div>';
  }

  /* ---------- 单条模型配置编辑 ---------- */
  A.providerEditor = function (id, onSaved) {
    if (A.migrateModels) A.migrateModels();   // 兜底：旧名在此处也升级，确保输入框显示新模型
    var p = id ? A.state.providers.find(function (x) { return x.id === id; }) : null;
    var isNew = !p;
    if (!p) p = { id: A.uid(), name: '自定义', baseUrl: '', apiKey: '', model: '', maxTokensParam: 'max_tokens', headers: '', extraBody: '' };
    var matched = A.PRESETS.find(function (x) { return x.baseUrl === p.baseUrl; });
    var pid = matched ? matched.id : 'custom';
    var presetOpts = A.PRESETS.map(function (x) {
      return '<option value="' + x.id + '"' + (x.id === pid ? ' selected' : '') + '>' + A.esc(x.name) + '</option>';
    }).join('');
    var modelOptsFor = function (x) {
      var list = x ? (x.models || (x.model ? [x.model] : [])) : [];
      return list.map(function (m) { return '<option value="' + A.esc(m) + '"></option>'; }).join('');
    };
    var curPreset = A.PRESETS.find(function (x) { return x.id === pid; });
    var modelOpts = modelOptsFor(curPreset);
    var html =
      '<div class="pm-label-row"><label class="pm-label">供应商（仅支持 OpenAI 兼容协议 API）</label>' +
      '<button type="button" id="peDoc" class="pm-link">查看文档 ↗</button></div>' +
      '<select id="pePreset">' + presetOpts + '</select>' +
      '<label class="pm-label" style="margin-top:14px">API Key</label>' +
      '<div class="pm-key-row"><div class="pm-key-wrap">' +
      '<input id="peKey" type="password" value="' + A.esc(p.apiKey) + '" placeholder="输入你的 API Key（本地服务可留空）">' +
      '<button type="button" id="peEye" class="pm-eye" title="显示 / 隐藏">显示</button></div>' +
      '<button type="button" id="peTest" class="tb">测试连接</button></div>' +
      '<label class="pm-label" style="margin-top:14px">模型名称</label>' +
      '<input id="peModel" list="peModels" value="' + A.esc(p.model) + '" placeholder="Auto / 模型名">' +
      '<datalist id="peModels">' + modelOpts + '</datalist>' +
      '<details class="pm-adv" id="peAdv"><summary>高级设置</summary>' +
      '<div class="field"><label>名称</label><input id="peName" value="' + A.esc(p.name) + '" placeholder="例如：我的 DeepSeek"></div>' +
      '<div class="field"><label>Base URL</label><input id="peUrl" value="' + A.esc(p.baseUrl) + '" placeholder="https://api.deepseek.com/v1"></div>' +
      '<div class="field"><label>Token 参数名</label><select id="peMaxKey"><option value="max_tokens"' + (p.maxTokensParam !== 'max_completion_tokens' ? ' selected' : '') + '>max_tokens（绝大多数）</option>' +
      '<option value="max_completion_tokens"' + (p.maxTokensParam === 'max_completion_tokens' ? ' selected' : '') + '>max_completion_tokens（部分 OpenAI 新模型）</option></select></div>' +
      '<div class="field"><label>额外请求头</label><input id="peHeaders" value="' + A.esc(p.headers || '') + '" placeholder="可选，JSON，如 {"X-Foo":"bar"}"></div>' +
      '<div class="field"><label>额外请求体</label><input id="peExtra" value="' + A.esc(p.extraBody || '') + '" placeholder="可选，JSON，如 {"top_p":0.9}"></div>' +
      '<div class="field"><label>思考模式</label><select id="peNoThink">' +
      '<option value="auto"' + (!p.noThink || p.noThink === 'auto' ? ' selected' : '') + '>自动（DeepSeek v4 默认关思考）</option>' +
      '<option value="on"' + (p.noThink === 'on' ? ' selected' : '') + '>始终关闭思考</option>' +
      '<option value="off"' + (p.noThink === 'off' ? ' selected' : '') + '>保留思考（部分模型需要）</option></select></div>' +
      '<div class="muted">调用地址会拼成：<b id="pePreview"></b></div>' +
      '</details>';
    var m = A.modal({
      title: isNew ? '添加模型' : '编辑 ' + p.name,
      html: html,
      buttons: [
        { label: '取消', onClick: function (c) { c(); } },
        { label: '保存', primary: true, onClick: function (c) {
          var v = collect();
          if (!v.baseUrl || !v.model) {
            A.el('peAdv').open = true;
            A.toast('请在高级设置里填 Base URL 和模型名称', true);
            return;
          }
          Object.assign(p, v);
          if (isNew) A.state.providers.push(p);
          A.state.activeProviderId = p.id;
          A.save(true); A.fillProviderSelects(); c();
          if (A.syncGatewayBanner) A.syncGatewayBanner();
          if (onSaved) onSaved();
          A.toast('已保存并设为当前模型');
        } }
      ],
      onMount: function (root) {
        A.$('.modal-foot', root).className = 'modal-foot pm-foot';
        var upd = function () { A.el('pePreview').textContent = A.endpoint(A.el('peUrl').value) || '（请先填 Base URL）'; };
        A.el('peUrl').addEventListener('input', upd); upd();
        A.el('pePreset').onchange = function () {
          var sel = A.el('pePreset');
          var x = A.PRESETS.find(function (q) { return q.id === sel.value; });
          if (!x) return;
          A.el('peName').value = x.name; A.el('peUrl').value = x.baseUrl; A.el('peModel').value = x.model;
          A.el('peModels').innerHTML = modelOptsFor(x);
          upd();
        };
        A.el('peDoc').onclick = function () { A.toast('接入说明见 设置 → 说明'); };
        A.el('peEye').onclick = function () {
          var i = A.el('peKey');
          var show = i.type === 'password';
          i.type = show ? 'text' : 'password';
          this.textContent = show ? '隐藏' : '显示';
        };
        A.el('peTest').onclick = async function () {
          var btn = this;
          var tmp = collect();
          btn.disabled = true; btn.textContent = '测试中…';
          var r = await A.llm.test(tmp);
          btn.disabled = false; btn.textContent = '测试连接';
          A.toast(r.ok ? '连接成功（' + r.ms + ' ms）' : '连接失败：' + String(r.message).slice(0, 120), !r.ok);
        };
      }
    });
    function collect() {
      return {
        name: A.el('peName').value.trim() || '自定义',
        baseUrl: A.el('peUrl').value.trim(),
        apiKey: A.el('peKey').value.trim(),
        model: A.el('peModel').value.trim(),
        maxTokensParam: A.el('peMaxKey').value,
        headers: A.el('peHeaders').value.trim(),
        extraBody: A.el('peExtra').value.trim(),
        noThink: A.el('peNoThink').value
      };
    }
    return m;
  };
})(window.App);
