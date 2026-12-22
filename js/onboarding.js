/* onboarding.js — 首次使用三步向导：选模型来源 → 配置 → 建第一部作品
   目标是把「装完不知道该干什么」压到 1 分钟内；全程可跳过，跳过不再打扰。 */
window.App = window.App || {};
(function (A) {
  'use strict';

  var FLAG = 'inkwell.onboarded.v1';
  var step = 1, source = 'gateway';

  function seen() { try { return localStorage.getItem(FLAG) === '1'; } catch (e) { return false; } }
  function markSeen() { try { localStorage.setItem(FLAG, '1'); } catch (e) { /* 隐私模式忽略 */ } }

  function isConfigured(p) {
    return !!p.apiKey || (A.isGatewayProvider && A.isGatewayProvider(p));
  }

  // 启动时不自动弹引导（用户要求去掉）；设置里的「重看新手向导」仍可手动打开
  A.maybeOnboard = function () { return false; };

  // 手动重开：跳过了、或者想重新配一遍模型时用。不清除已读标记之外的任何数据。
  A.reopenOnboard = function () {
    try { localStorage.removeItem(FLAG); } catch (e) { /* 隐私模式忽略 */ }
    return A.onboard();
  };

  function stepsHtml() {
    var names = ['选择模型来源', '配置模型', '开始写作'];
    return '<div class="ob-steps">' + names.map(function (n, i) {
      var n1 = i + 1;
      return '<span class="' + (n1 === step ? 'on' : (n1 < step ? 'done' : '')) + '">' + n1 + ' · ' + n + '</span>';
    }).join('') + '</div>';
  }

  function footHtml(nextLabel, canBack) {
    return '<div class="row" style="margin-top:16px">' +
      '<button id="obSkip" class="tb">跳过引导</button><span class="grow"></span>' +
      (canBack ? '<button id="obBack" class="tb">上一步</button>' : '') +
      '<button id="obNext" class="primary">' + nextLabel + '</button></div>';
  }

  A.onboard = function () {
    step = 1; source = 'gateway';
    var m = A.modal({
      title: '欢迎使用笔墨',
      wide: true,
      html: '<div id="obBody"></div>',
      buttons: [],
      onClose: function () { markSeen(); }
    });
    render(m);
    return m;
  };

  function render(m) {
    var body = A.el('obBody');
    if (!body) return;
    if (step === 1) renderStep1(body, m);
    else if (step === 2) renderStep2(body, m);
    else renderStep3(body, m);
  }

  function bindFoot(body, m, onNext) {
    var skip = A.el('obSkip'), back = A.el('obBack'), next = A.el('obNext');
    if (skip) skip.onclick = function () { markSeen(); m.close(); };
    if (back) back.onclick = function () { step--; render(m); };
    if (next) next.onclick = onNext;
  }

  function renderStep1(body, m) {
    body.innerHTML = stepsHtml() +
      '<h3 style="margin:6px 0 4px">先选一个模型来源</h3>' +
      '' +
      '<div class="create-cards">' +
      '<div class="create-card" data-src="gateway"><div class="ct">本地免费网关（推荐）</div>' +
      '<div class="cd">本机装了 dsh-our-free-model 就能用二十多个免费模型，不用申请 Key</div>' +
      '<span class="go">用它 →</span></div>' +
      '<div class="create-card" data-src="api"><div class="ct">官方 API Key</div>' +
      '<div class="cd">DeepSeek / 通义千问 / 豆包 / 智谱等，填 Base URL + Key + 模型名</div>' +
      '<span class="go">用它 →</span></div>' +
      '</div>' +
      '<div class="row" style="margin-top:14px"><button id="obSkip" class="tb">跳过引导</button></div>';
    A.$$('[data-src]', body).forEach(function (c) {
      c.onclick = function () { source = c.dataset.src; step = 2; render(m); };
    });
    A.el('obSkip', body).onclick = function () { markSeen(); m.close(); };
  }

  function renderStep2(body, m) {
    if (source === 'gateway') {
      body.innerHTML = stepsHtml() +
        '<h3 style="margin:6px 0 4px">启用本地免费网关</h3>' +
        '<div class="ofm-status"><span class="dot" id="obDot"></span><span id="obText">正在检测 127.0.0.1:18900 …</span></div>' +
        '<div class="field"><label>网关 Key（可选）</label><input id="obKey" placeholder="ofm-...（网关要求鉴权时才需要）"></div>' +
        '<div class="muted">Key 在 <code>%USERPROFILE%\\.our-free-model\\settings.json</code> 的 <code>forwardKey</code> 字段。' +
        '未启动时，运行本地网关目录中的 <code>start-gateway.bat</code> 即可。</div>' +
        '<div class="row"><button id="obProbe" class="tb">重新检测</button></div>' +
        footHtml('启用并继续', true);
      var probe = function () {
        var dot = A.el('obDot'), txt = A.el('obText');
        A.probeGateway(2000).then(function (ok) {
          if (!dot || !txt) return;
          dot.className = 'dot ' + (ok ? 'green' : 'red');
          txt.textContent = ok
            ? '网关运行中，可以直接启用'
            : '网关未启动：可以先继续，稍后启动网关后顶部会有提示';
        });
      };
      A.el('obProbe', body).onclick = probe;
      probe();
      bindFoot(body, m, function () {
        var p = A.state.providers.find(function (x) { return x.id === 'ofm'; });
        var preset = A.PRESETS.find(function (x) { return x.id === 'ofm'; });
        if (!p) {
          p = { id: 'ofm', name: preset.name, baseUrl: preset.baseUrl, model: preset.model, apiKey: '', enabled: false };
          A.state.providers.push(p);
        }
        if (!p.baseUrl) p.baseUrl = preset.baseUrl;
        if (!p.model) p.model = preset.model;
        var k = (A.el('obKey', body).value || '').trim();
        if (k) p.apiKey = k;
        A.state.activeProviderId = p.id;
        A.save(true); A.fillProviderSelects();
        if (A.syncGatewayBanner) A.syncGatewayBanner();
        step = 3; render(m);
      });
      return;
    }

    var presets = A.PRESETS.filter(function (x) { return x.id !== 'ofm'; });
    body.innerHTML = stepsHtml() +
      '<h3 style="margin:6px 0 4px">填一个官方 API</h3>' +
      '<div class="field"><label>厂商预设</label><select id="obPreset"><option value="">手动填写</option>' +
      presets.map(function (x) { return '<option value="' + A.esc(x.id) + '">' + A.esc(x.name) + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="field"><label>Base URL</label><input id="obUrl" placeholder="https://api.deepseek.com/v1"></div>' +
      '<div class="field"><label>API Key</label><input id="obKey" type="password" placeholder="sk-..."></div>' +
      '<div class="field"><label>模型名</label><input id="obModel" placeholder="deepseek-v4-flash"></div>' +
      '<div class="muted">新用户一般有免费额度，去各家控制台申请。报跨域错误就改用本地反代地址。</div>' +
      footHtml('保存并继续', true);

    A.el('obPreset', body).onchange = function () {
      var x = A.PRESETS.find(function (q) { return q.id === this.value; }, A.el('obPreset', body));
      if (!x) return;
      A.el('obUrl', body).value = x.baseUrl;
      A.el('obModel', body).value = x.model;
    };
    bindFoot(body, m, function () {
      var url = A.el('obUrl', body).value.trim();
      var key = A.el('obKey', body).value.trim();
      var model = A.el('obModel', body).value.trim();
      var pid = A.el('obPreset', body).value;
      if (!url || !model) { A.toast('Base URL 和模型名不能为空', true); return; }
      if (!key) { A.toast('官方 API 需要 Key；想零成本请返回上一步选本地免费网关', true); return; }
      var p = pid ? A.state.providers.find(function (x) { return x.id === pid; }) : null;
      if (!p) {
        p = { id: A.uid(), name: '自定义', baseUrl: '', apiKey: '', model: '', maxTokensParam: 'max_tokens', headers: '', extraBody: '' };
        A.state.providers.push(p);
      }
      var preset = A.PRESETS.find(function (x) { return x.id === pid; });
      p.baseUrl = url; p.apiKey = key; p.model = model;
      if (preset) p.name = preset.name;
      A.state.activeProviderId = p.id;
      A.save(true); A.fillProviderSelects();
      step = 3; render(m);
    });
  }

  function renderStep3(body, m) {
    body.innerHTML = stepsHtml() +
      '<h3 style="margin:6px 0 4px">创建第一部作品</h3>' +
      '<div class="field"><label>书名</label><input id="obTitle" placeholder="可以先空着，之后随时改"></div>' +
      '<div class="field"><label>题材</label><input id="obGenre" placeholder="例如：都市异能 / 古言 / 悬疑"></div>' +
      '<div class="muted">创建后自带「第一章」和「世界观设定」两个文档，可以直接开写。</div>' +
      footHtml('开始写作', true);
    bindFoot(body, m, function () {
      var b = A.newBook({
        title: A.el('obTitle', body).value.trim() || '未命名作品',
        genre: A.el('obGenre', body).value.trim()
      });
      A.newDoc(b.id, { type: 'chapter', title: '第一章' });
      A.newDoc(b.id, { type: 'setting', title: '世界观设定', content: '【题材】\n【核心冲突】\n【主角金手指与代价】\n' });
      A.newChat(b.id, 'chat');
      A.save(true);
      markSeen();
      m.close();
      A.openBook(b.id);
      A.toast('已创建作品，右侧对话区可以直接让 AI 续写');
    });
  }
})(window.App);
