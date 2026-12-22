/* ui-tools.js — 工具箱、工作流、降 AI、扫榜 / 百书熔炉 */
window.App = window.App || {};
(function (A) {
  'use strict';

  var toolGroup = 'ai', toolId = 'title';
  var flowRunning = false, flowStop = false, rankBusy = false, flowSignal = null;

  /* ---------- 工具图标：线性 SVG，按工具语义取形，随主题着色 ---------- */
  var ICONS = {
    title: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    intro: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/>',
    goldfinger: '<path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/>',
    outline: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>',
    detailed: '<path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>',
    opening: '<path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z"/><path d="M16 8L2 22"/><path d="M17.5 15H9"/>',
    character: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    brainstorm: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
    prose: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
    assistant: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
    split: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.12 15.88"/><path d="M14.47 14.48L20 20"/><path d="M8.12 8.12L12 12"/>',
    names: '<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><path d="M7 7h.01"/>',
    cover: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>',
    poster: '<path d="M3 11l18-5v12L3 13v-2z"/><path d="M6 12.5V19a2 2 0 0 0 2 2h1a1 1 0 0 0 1-1v-6.5"/>',
    merge: '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M6 21V9a9 9 0 0 0 9 9"/>',
    splitfile: '<path d="M6 3v12"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
    range: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>',
    _default: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 8v8M8 12h8"/>'
  };
  function iconHtml(id) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[id] || ICONS._default) + '</svg>';
  }

  /* ================= 工具箱 ================= */
  A.onView.toolbox = function () { renderToolbox(); };

  function renderToolbox() {
    A.$$('#toolboxTabs button').forEach(function (b) { b.classList.toggle('active', b.dataset.group === toolGroup); });
    var list = A.templatesByGroup(toolGroup);
    A.el('toolCards').innerHTML = list.map(function (t) {
      return '<button class="tool-card' + (t.local ? ' is-local' : '') + (t.id === toolId ? ' active' : '') + '" data-tool="' + A.esc(t.id) + '">' +
        (t.local ? '<span class="tbadge">本机</span>' : '') +
        '<span class="ticon">' + iconHtml(t.id) + '</span>' +
        '<span class="tname">' + A.esc(t.name) + '</span></button>';
    }).join('');
    if (!list.some(function (t) { return t.id === toolId; })) toolId = list[0] ? list[0].id : '';
    selectTool(toolId);
  }

  function selectTool(id) {
    toolId = id;
    var t = A.template(id) || (A.state.customTemplates || []).find(function (x) { return x.id === id; });
    A.$$('[data-tool]').forEach(function (b) { b.classList.toggle('active', b.dataset.tool === id); });
    if (!t) {
      A.el('runTitle').textContent = '';
      A.el('runDesc').textContent = '';
      A.el('runForm').innerHTML = '';
      return;
    }
    A.el('runTitle').innerHTML = '<span class="rt-icon">' + iconHtml(t.id) + '</span><span>' + A.esc(t.name) + '</span>' +
      (t.local ? '<span class="badge">本机 · 不耗 Token</span>' : '');
    A.el('runDesc').textContent = t.desc;
    var ed = A.el('editor');
    var ctxText = ed && ed.value ? ed.value : '';
    A.el('runForm').innerHTML = A.fieldsHtml(t.fields, {}, ctxText) ||
      '<div class="muted">这个工具不需要额外参数，直接点生成。</div>';
    // 表单里的文本框随内容撑高：素材可能上千字
    A.$$('#runForm textarea').forEach(function (ta) { A.autoGrow(ta); });
    A.el('toolOutput').textContent = '';
    A.el('runStatus').textContent = '';
  }

  function toolValues(fields) {
    return A.fieldsRead(A.el('runForm'), fields);
  }

  async function runTool() {
    var t = A.template(toolId) || (A.state.customTemplates || []).find(function (x) { return x.id === toolId; });
    if (!t) return;
    var v = toolValues(t.fields);
    var out = A.el('toolOutput');

    // 必填项没填就别发请求；「正文/素材」留空时回退当前章节，仍为空则明确拦下
    var missing = (t.fields || []).filter(function (f) { return f.required && !(v[f.key] || '').trim(); });
    if (missing.length) {
      A.toast('请先填写「' + missing[0].label + '」', true);
      var first = A.$$('#runForm [data-k]').find(function (i) { return i.dataset.k === missing[0].key; });
      if (first) first.focus();
      return;
    }
    (t.fields || []).forEach(function (f) {
      if (f.fromEditor && !(v[f.key] || '').trim()) {
        var ed = A.el('editor'), d = A.activeDoc();
        v[f.key] = (ed && ed.selectionEnd > ed.selectionStart)
          ? ed.value.slice(ed.selectionStart, ed.selectionEnd)
          : (d ? d.content : '');
      }
    });
    var needsText = (t.fields || []).some(function (f) { return f.key === 'text'; });
    if (needsText && !(v.text || '').trim()) {
      A.toast('缺少正文素材：先在编辑器写点内容，或在输入框里粘贴', true);
      return;
    }

    if (t.local) {
      out.textContent = '处理中…';
      try {
        var r = t.runLocal(v, { book: A.activeBook(), doc: A.activeDoc() });
        out.textContent = typeof r === 'string' ? r : JSON.stringify(r, null, 2);
        A.el('runStatus').textContent = '本机处理完成';
      } catch (e) { out.textContent = '【失败】' + e.message; A.el('runStatus').textContent = '失败'; }
      return;
    }
    var prompt = t.build(v, { text: v.text || '', question: v.question || '' });
    if (t.group === 'ai' && v.text && prompt.indexOf(v.text) < 0) prompt += '\n\n--- 素材 ---\n' + v.text;
    await A.runAI({
      prompt: prompt, outputEl: out, statusEl: A.el('runStatus'),
      sendBtn: A.el('btnRunTool'), stopBtn: A.el('btnRunStop')
    });
  }

  function bindToolbox() {
    A.$$('#toolboxTabs button').forEach(function (b) {
      b.onclick = function () { toolGroup = b.dataset.group; renderToolbox(); };
    });
    A.el('toolCards').onclick = function (e) {
      var c = e.target.closest('[data-tool]'); if (c) selectTool(c.dataset.tool);
    };
    A.el('btnRunTool').onclick = runTool;
    A.el('btnCopyTool').onclick = function () { A.copy(A.el('toolOutput').textContent); };
    A.el('btnDownloadTool').onclick = function () {
      A.download('笔墨-' + toolId + '.txt', A.el('toolOutput').textContent);
    };
    A.el('btnToolToDoc').onclick = function () {
      var b = A.activeBook(); if (!b) { A.toast('请先打开或创建一部作品', true); return; }
      var txt = A.el('toolOutput').textContent; if (!txt) { A.toast('结果为空', true); return; }
      var d = A.newDoc(b.id, { type: 'note', title: (A.template(toolId) || { name: '工具结果' }).name + ' ' + A.fmtTime().slice(-5), content: txt });
      A.save(); A.toast('已存为文档：' + d.title);
    };
    A.el('btnToolToEditor').onclick = function () {
      var txt = A.el('toolOutput').textContent; if (!txt) { A.toast('结果为空', true); return; }
      A.insertAtCursor(txt, false);
      A.showView('editor'); A.renderAllEditor(); A.toast('已写入编辑器');
    };
  }

  /* ================= 工作流 ================= */
  A.onView.flow = function () { renderFlow(); };

  function stepState() {
    if (!A.state.flowSteps) {
      A.state.flowSteps = A.FLOW_STEPS.map(function (s) { return { id: s.id, enabled: true, extra: '' }; });
    }
    return A.state.flowSteps;
  }

  function renderFlow() {
    var sel = A.el('flowBook');
    sel.innerHTML = '<option value="__new__">＋ 新建一部作品</option>' + A.state.books.filter(function (b) { return !b.trashed; })
      .map(function (b) { return '<option value="' + b.id + '"' + (b.id === A.state.activeBookId ? ' selected' : '') + '>' + A.esc(b.title) + '</option>'; }).join('');
    A.fillProviderSelects();
    var steps = stepState();
    A.el('flowSteps').innerHTML = steps.map(function (s, i) {
      var meta = A.FLOW_STEPS.find(function (x) { return x.id === s.id; }) || { name: s.id, desc: '' };
      return '<div class="flow-step" data-step="' + i + '" id="fs' + i + '">' +
        '<input type="checkbox" data-en="' + i + '" ' + (s.enabled ? 'checked' : '') + ' title="启用这一步">' +
        '<div class="fnum">' + (i + 1) + '</div>' +
        '<div class="fbody"><div class="fname">' + A.esc(meta.name) + ' <span class="dim small">' + A.esc(meta.desc) + '</span></div>' +
        '<textarea class="fprompt" data-ex="' + i + '" placeholder="附加要求（可选），例如：偏悬疑、不要系统流">' + A.esc(s.extra || '') + '</textarea></div>' +
        '<span class="fstatus" data-st="' + i + '"></span></div>';
    }).join('');
    A.$$('[data-en]').forEach(function (i) { i.onchange = function () { stepState()[Number(i.dataset.en)].enabled = i.checked; A.save(); }; });
    A.$$('[data-ex]').forEach(function (i) { i.oninput = function () { stepState()[Number(i.dataset.ex)].extra = i.value; A.save(); }; });
    A.$$('[data-ex]').forEach(function (ta) { A.autoGrow(ta, 260); });
    A.autoGrow(A.el('flowIdea'), 260);
  }

  async function runFlow() {
    if (flowRunning) return;
    var idea = A.el('flowIdea').value.trim();
    if (!idea) { A.toast('先写一句灵感', true); return; }
    if (!A.ensureProvider()) return;
    var bookId = A.el('flowBook').value;
    var b;
    if (bookId === '__new__') {
      b = A.newBook({ title: idea.slice(0, 14) || '新作品', intro: idea });
      A.newChat(b.id, 'chat');
    } else b = A.book(bookId);
    if (!b) { A.toast('目标作品不存在', true); return; }
    A.state.activeBookId = b.id;

    var steps = stepState().filter(function (s) { return s.enabled; });
    if (!steps.length) { A.toast('至少勾选一个步骤', true); return; }
    flowRunning = true; flowStop = false;
    flowSignal = new AbortController();
    A.el('btnFlowRun').disabled = true; A.el('btnFlowStop').disabled = false;
    A.el('flowResults').innerHTML = '';
    var prev = '', ideaText = idea;
    for (var i = 0; i < steps.length; i++) {
      if (flowStop) break;
      var meta = A.FLOW_STEPS.find(function (x) { return x.id === steps[i].id; });
      if (!meta) continue;
      var row = A.$('#fs' + stepState().indexOf(steps[i]));
      if (row) { row.classList.add('running'); A.$('[data-st]', row).textContent = '生成中…'; }
      A.el('flowStatus').textContent = '正在执行 ' + (i + 1) + '/' + steps.length + '：' + meta.name;
      var prompt = meta.prompt(ideaText, prev || ideaText) + (steps[i].extra ? '\n\n附加要求：' + steps[i].extra : '');
      try {
        var r = await A.llm.chat({
          provider: A.provider(A.el('flowProvider').value) || A.activeProvider(),
          stream: false,
          messages: A.llm.buildMessages({ prompt: prompt, refs: A.getContextRefs() }),
          signal: flowSignal.signal
        });
        prev = r.content;
        var type = /opening|chapter/.test(meta.id) ? 'chapter' : (/detailed|outline/.test(meta.id) ? 'outline' : 'setting');
        var title = meta.name + (type === 'chapter' ? ' · ' + (i + 1) : '');
        A.newDoc(b.id, { type: type, title: title, content: r.content });
        A.save();
        var div = document.createElement('div');
        div.className = 'flow-result';
        div.innerHTML = '<h4>' + A.esc(meta.name) + ' <span class="dim small">已存为文档 · ' + A.chars(r.content) + ' 字</span></h4><pre>' + A.esc(r.content) + '</pre>';
        A.el('flowResults').appendChild(div);
        if (row) { row.classList.remove('running'); row.classList.add('done'); A.$('[data-st]', row).textContent = '完成'; }
      } catch (e) {
        if (flowStop) {
          A.el('flowStatus').textContent = '已停止';
          if (row) { row.classList.remove('running'); A.$('[data-st]', row).textContent = '已停止'; }
        } else {
          A.toast(meta.name + ' 失败：' + String(e.message).slice(0, 120), true);
          A.el('flowStatus').textContent = '在「' + meta.name + '」处中断';
          if (row) { row.classList.remove('running'); A.$('[data-st]', row).textContent = '失败'; }
        }
        break;
      }
    }
    flowRunning = false; flowSignal = null;
    A.el('btnFlowRun').disabled = false; A.el('btnFlowStop').disabled = true;
    if (!flowStop) { A.el('flowStatus').textContent = '全部完成，已存 ' + A.el('flowResults').children.length + ' 个文档'; A.toast('工作流完成，可到书架打开作品查看'); }
  }

  function bindFlow() {
    A.el('btnFlowRun').onclick = runFlow;
    A.el('btnFlowStop').onclick = function () {
      flowStop = true;
      if (flowSignal) flowSignal.abort();   // 只停工作流自己，不动编辑器里正在跑的生成
      A.el('flowStatus').textContent = '正在停止…';
    };
  }

  /* ================= 降 AI ================= */
  A.onView.humanize = function () { A.fillProviderSelects(); A.autoGrow(A.el('humInput'), 640); };

  function bindHumanize() {
    var inp = A.el('humInput');
    inp.oninput = function () { A.el('humInCount').textContent = A.chars(inp.value) + ' 字'; A.autoGrowFit(inp); };
    A.el('btnHumFromEditor').onclick = function () {
      var ed = A.el('editor');
      if (!ed || !ed.value.trim()) { A.toast('编辑器里还没有内容', true); return; }
      inp.value = ed.selectionEnd > ed.selectionStart ? ed.value.slice(ed.selectionStart, ed.selectionEnd) : ed.value;
      inp.oninput(); A.toast('已载入');
    };
    A.el('btnHumFile').onclick = async function () {
      var files = await A.pickFiles('.txt,.md,text/plain', false); if (!files.length) return;
      inp.value = await A.readText(files[0]); inp.oninput();
    };
    A.el('btnHumClear').onclick = function () { inp.value = ''; inp.oninput(); A.el('humOutput').textContent = ''; };
    A.el('btnHumRun').onclick = async function () {
      var text = inp.value;
      if (!text.trim()) { A.toast('先粘贴要改写的正文', true); return; }
      if (text.length > 10000) { text = text.slice(0, 10000); A.toast('单次上限 1 万字，已截取前 1 万字'); }
      var prompt = A.humanizePrompt(A.el('humType').value, A.el('humDepth').value, text);
      await A.runAI({
        prompt: prompt, outputEl: A.el('humOutput'), statusEl: A.el('humStatus'),
        sendBtn: A.el('btnHumRun'), stopBtn: A.el('btnHumStop'),
        providerId: A.el('humProvider').value,
        onDelta: function (p, full) { A.el('humOutCount').textContent = A.chars(full) + ' 字'; },
        onDone: function (full) { A.el('humOutCount').textContent = A.chars(full) + ' 字'; }
      });
    };
    A.el('btnHumCopy').onclick = function () { A.copy(A.el('humOutput').textContent); };
    A.el('btnHumTxt').onclick = function () { A.download('降AI改写.txt', A.el('humOutput').textContent); };
    A.el('btnHumWord').onclick = function () {
      A.download('降AI改写.docx', A.docxFromText('降AI改写', A.el('humOutput').textContent));
    };
    A.el('btnHumWordOld').onclick = function () {
      A.download('降AI改写.doc', A.wordHtml('降AI改写', A.el('humOutput').textContent));
    };
    A.el('btnHumToEditor').onclick = function () {
      var txt = A.el('humOutput').textContent; if (!txt) { A.toast('结果为空', true); return; }
      A.insertAtCursor(txt, false); A.showView('editor'); A.renderAllEditor(); A.toast('已写入编辑器');
    };
  }

  /* ================= 扫榜 / 熔炉 ================= */
  A.onView.rank = function () { A.fillProviderSelects(); renderRank(); };

  var DEMO = [
    { title: '凡骨', author: '更俗', tag: '东方仙侠', intro: '世家灵骨共分四品，主角偏偏是个无骨凡胎，却在一场灭门后拾起一卷残谱。' },
    { title: '神遇者', author: '天蚕土', tag: '传统玄幻', intro: '世间生灵，体生异骨，可铭刻承袭诸灵妙法。少年自边陲入世，第一枚骨纹却刻错了。' },
    { title: '持烛入宋', author: '紫极翁', tag: '历史古代', intro: '一盏铜灯，照见汴京十年前的那场火；他每次点灯，都要少活一天。' },
    { title: '我以孤仙镇百鬼', author: '紫梦游龙', tag: '悬疑灵异', intro: '我出生那天，院子里落下了十九道雷。算命先生说，我是天生妖胎，一生活不过十八。' },
    { title: '披夜：我在恐怖游戏里暴富', author: '阿二不二', tag: '悬疑脑洞', intro: '副本里的钱能带出现实，代价是每次通关都会忘掉一个人的名字。' },
    { title: '精灵：穿超古代的我只想退休', author: '爱吃脆桃', tag: '动漫衍生', intro: '穿越到超古代，只想种田养老，可每一季都有人来请他拯救世界。' }
  ];

  function renderRank() {
    var list = A.state.rankSources || [];
    var sel = list.filter(function (s) { return s.selected; });
    A.el('rankSelInfo').textContent = '已选 ' + sel.length + ' / 2-5 本';
    A.el('rankList').innerHTML = list.map(function (s, i) {
      return '<div class="rank-item ' + (s.selected ? 'sel' : '') + '" data-r="' + i + '">' +
        '<div class="rnum">' + (i + 1) + '</div><div style="min-width:0;flex:1">' +
        '<div class="rtitle">' + A.esc(s.title) + '</div>' +
        '<div class="rmeta">' + A.esc(s.author || '—') + ' · ' + A.esc(s.tag || '—') + (s.excerpt ? ' · 已载入节选' : '') + '</div>' +
        '<div class="rintro">' + A.esc(s.intro || '') + '</div></div>' +
        '<button class="mini" data-rdel="' + i + '">×</button></div>';
    }).join('') || '<div class="muted">还没有对标书。可以填榜单接口拉取，载入示例，或导入本地 .txt。</div>';

    var weights = A.state.rankWeights || {};
    A.el('rankWeights').innerHTML = sel.length ? sel.map(function (s) {
      var w = weights[s.id] == null ? Math.round(100 / sel.length) : weights[s.id];
      return '<div class="weight-row"><span style="width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + A.esc(s.title) + '</span>' +
        '<input type="range" min="0" max="100" value="' + w + '" data-w="' + A.esc(s.id) + '">' +
        '<span class="wv" data-wv="' + A.esc(s.id) + '">' + w + '%</span></div>';
    }).join('') : '<div class="muted">先在上方点选 2-5 本对标书。</div>';
    A.$$('[data-w]').forEach(function (i) {
      i.oninput = function () {
        A.state.rankWeights = A.state.rankWeights || {};
        A.state.rankWeights[i.dataset.w] = Number(i.value);
        A.$('[data-wv="' + i.dataset.w + '"]').textContent = i.value + '%';
      };
      i.onchange = function () { A.save(); };
    });
    A.$$('[data-r]').forEach(function (card) {
      card.onclick = function (e) {
        if (e.target.closest('[data-rdel]')) return;
        var s = A.state.rankSources[Number(card.dataset.r)];
        var n = A.state.rankSources.filter(function (x) { return x.selected; }).length;
        if (!s.selected && n >= 5) { A.toast('最多选 5 本', true); return; }
        s.selected = !s.selected; A.save(); renderRank();
      };
    });
    A.$$('[data-rdel]').forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation(); A.state.rankSources.splice(Number(b.dataset.rdel), 1); A.save(); renderRank();
      };
    });
  }

  function normWeights(sel) {
    var w = A.state.rankWeights || {};
    var vals = sel.map(function (s) { return w[s.id] == null ? 20 : Number(w[s.id]); });
    var sum = vals.reduce(function (a, b) { return a + b; }, 0) || 1;
    return vals.map(function (v) { return Math.round(v / sum * 100); });
  }

  function bindRank() {
    A.el('btnRankFetch').onclick = async function () {
      var url = A.el('rankApi').value.trim();
      if (!url) { A.toast('先填榜单接口 URL', true); return; }
      var ctrl = new AbortController();
      var timer = setTimeout(function () { ctrl.abort(); }, 10000);
      try {
        var r = await fetch(url, { signal: ctrl.signal });
        clearTimeout(timer);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        var data = await r.json();
        if (!Array.isArray(data)) throw new Error('返回不是数组');
        var seen = {};
        A.state.rankSources.forEach(function (s) { seen[s.title] = 1; });
        var added = 0;
        data.slice(0, 40).forEach(function (x) {
          var title = x.title || x.name || '未命名';
          if (seen[title]) return;
          seen[title] = 1; added++;
          A.state.rankSources.push({ id: A.uid(), title: title, author: x.author || '', tag: x.tag || x.category || '', intro: x.intro || x.desc || '', excerpt: '', selected: false });
        });
        A.save(); renderRank(); A.toast('拉取 ' + data.length + ' 条，新增 ' + added + ' 条');
      } catch (e) {
        clearTimeout(timer);
        var msg = /abort/i.test(String(e && e.message)) ? '请求超时（10 秒）' : (e.message || e);
        A.toast('拉取失败：' + msg + '。接口需允许跨域（CORS）', true);
      }
    };
    A.el('btnRankDemo').onclick = function () {
      var seen = {};
      A.state.rankSources.forEach(function (s) { seen[s.title] = 1; });
      var added = 0;
      DEMO.forEach(function (x) {
        if (seen[x.title]) return;
        seen[x.title] = 1; added++;
        A.state.rankSources.push(Object.assign({ id: A.uid(), selected: false, excerpt: '', demo: true }, x));
      });
      A.save(); renderRank();
      A.toast(added ? '已载入 ' + added + ' 条示例数据（非实时榜单）' : '示例数据已在列表中，未重复添加');
    };
    A.el('btnRankAdd').onclick = function () {
      A.modal({ title: '手工添加对标书', html:
        '<div class="field"><label>书名</label><input id="raTitle"></div>' +
        '<div class="field"><label>作者</label><input id="raAuthor"></div>' +
        '<div class="field"><label>分类</label><input id="raTag"></div>' +
        '<div class="field"><label>简介</label><textarea id="raIntro"></textarea></div>',
        buttons: [
          { label: '取消', onClick: function (c) { c(); } },
          { label: '添加', primary: true, onClick: function (c) {
            var t = A.el('raTitle').value.trim(); if (!t) { A.toast('书名不能为空', true); return; }
            A.state.rankSources.push({ id: A.uid(), title: t, author: A.el('raAuthor').value.trim(), tag: A.el('raTag').value.trim(), intro: A.el('raIntro').value.trim(), excerpt: '', selected: false });
            A.save(); c(); renderRank();
          } }
        ] });
    };
    A.el('btnRankImport').onclick = async function () {
      var files = await A.pickFiles('.txt,.md,text/plain', true);
      if (!files.length) return;
      for (var i = 0; i < files.length; i++) {
        var text = await A.readText(files[i]);
        A.state.rankSources.push({
          id: A.uid(), title: files[i].name.replace(/\.(txt|md)$/i, ''), author: '本地导入', tag: '本地书籍',
          intro: text.slice(0, 120).replace(/\n/g, ' '), excerpt: text.slice(0, 30000), selected: false
        });
      }
      A.save(); renderRank(); A.toast('已导入，仅截取每本前 3 万字用于分析');
    };
    A.el('btnRankClear').onclick = async function () {
      if (!await A.confirm('清空全部对标书与本地节选？')) return;
      A.state.rankSources = []; A.state.rankWeights = {}; A.save(); renderRank();
    };
    A.el('btnRankRun').onclick = async function () {
      if (rankBusy) return;
      var sel = (A.state.rankSources || []).filter(function (s) { return s.selected; });
      if (sel.length < 2) { A.toast('至少选 2 本对标书', true); return; }
      var weights = normWeights(sel);
      var prompt = A.forgePrompt(sel.map(function (s) {
        return { title: s.title, author: s.author, tag: s.tag, intro: s.intro, excerpt: s.excerpt };
      }), weights, A.el('rankIdea').value.trim());
      rankBusy = true;
      await A.runAI({
        prompt: prompt, outputEl: A.el('rankOutput'), statusEl: A.el('rankStatus'),
        sendBtn: A.el('btnRankRun'), stopBtn: A.el('btnRankStopRank'),
        providerId: A.el('rankProvider').value,
        onDone: function () { A.toast('熔铸方案已生成，可存为新作品'); }
      });
      rankBusy = false;
      A.el('rankSelInfo').textContent = '已选 ' + sel.length + ' / 2-5 本';
    };
    A.el('btnRankCopy').onclick = function () { A.copy(A.el('rankOutput').textContent); };
    A.el('btnRankToDoc').textContent = '存为新作品';
    A.el('btnRankToDoc').onclick = function () {
      var txt = A.el('rankOutput').textContent; if (!txt) { A.toast('还没有生成方案', true); return; }
      var b = A.newBook({ title: '熔铸新书 ' + A.fmtDate(), intro: (A.el('rankIdea').value || '百书熔炉生成').slice(0, 80) });
      A.newDoc(b.id, { type: 'outline', title: '熔铸方案', content: txt });
      A.newDoc(b.id, { type: 'chapter', title: '第一章', content: '' });
      A.newChat(b.id, 'chat');
      A.save(true); A.toast('已创建新作品'); A.openBook(b.id);
    };
  }

  A.bindTools = function () { bindToolbox(); bindFlow(); bindHumanize(); bindRank(); };
})(window.App);
