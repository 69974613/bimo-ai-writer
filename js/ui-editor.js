/* ui-editor.js — 编辑器、文件树、对话区、正文工具、时光机、导入导出 */
window.App = window.App || {};
(function (A) {
  'use strict';

  var undoStack = [], redoStack = [], lastSnapshot = 0, lastUndoPush = 0, autoTimer = null, prevValue = '', editStartContent = null;
  var renderedDocId = null;   // 编辑器当前真正载入的文档；beforeunload 只同步这一篇，避免空编辑器覆盖新文档
  var highlightOn = false, lastSel = null, speaking = false, tempRefs = [];
  var COLORS = ['#e8b23a', '#5aa6d1', '#d1786a', '#7db58e', '#a888cf'];

  A.onView.editor = function () { renderAll(); };

  /* ---------- 打开作品 / 文档 ---------- */
  A.openBook = function (id) {
    var b = A.book(id);
    if (!b) { A.toast('作品不存在', true); return; }
    A.state.activeBookId = id;
    tempRefs = [];
    A.invalidateWordCache();
    if (!b.docs.length) A.newDoc(id, { type: 'chapter', title: '第一章' });
    var list = b.docs.filter(function (d) { return d.type === 'chapter'; });
    if (!b.docs.some(function (d) { return d.id === A.state.activeDocId; })) {
      A.state.activeDocId = (list[0] || b.docs[0]).id;
    }
    if (!b.chats.length) A.newChat(id, A.state.chatMode);
    A.save();
    A.showView('editor');
  };

  function flush() {
    var d = A.activeDoc(), ed = A.el('editor');
    if (d && ed && renderedDocId === d.id) { d.content = ed.value; A.updateWordCache(d); A.touchDoc(d, false); }
  }

  function openDoc(id) {
    flush();
    A.state.activeDocId = id;
    undoStack = []; redoStack = [];
    A.save();
    renderAll();
  }
  A.openDoc = openDoc;

  function renderAll() {
    var b = A.activeBook(), d = A.activeDoc();
    A.el('ftBookName').textContent = b ? b.title : '未选择作品';
    renderDocTree();
    renderEditor();
    renderChat();
    renderCtx();
    renderPromptSelect();
    A.fillProviderSelects();
  }

  /* ---------- 文件树 ---------- */
  function renderDocTree() {
    var b = A.activeBook(), box = A.el('docTree');
    if (!b) { box.innerHTML = '<div class="dim" style="padding:10px">未打开作品</div>'; return; }
    var q = (A.el('docSearch').value || '').trim().toLowerCase();
    var groups = [
      { key: 'setting', label: '设定' }, { key: 'character', label: '角色' },
      { key: 'knowledge', label: '知识库' }, { key: 'outline', label: '大纲 / 细纲' },
      { key: 'note', label: '笔记' }
    ];
    var html = '';
    groups.forEach(function (g) {
      var docs = b.docs.filter(function (d) { return d.type === g.key && (!q || d.title.toLowerCase().indexOf(q) >= 0); });
      if (!docs.length && q) return;
      html += '<div class="doc-group-title"><span>' + g.label + '</span><span class="grow"></span>' +
        '<button class="mini" data-add="' + g.key + '" style="padding:0 5px">＋</button></div>';
      html += docs.map(function (d) { return nodeHtml(d, ''); }).join('');
    });
    var byOrder = function (x, y) { return (x.order || 0) - (y.order || 0); };
    (b.volumes || []).forEach(function (v) {
      var chapters = b.docs.filter(function (d) { return d.type === 'chapter' && d.vol === v.id && (!q || d.title.toLowerCase().indexOf(q) >= 0); }).sort(byOrder);
      if (!chapters.length && q) return;
      html += '<div class="doc-group-title" data-vol-head="' + v.id + '" title="右键可重命名分卷"><span class="grow">📁 ' + A.esc(v.title) + '</span>' +
        '<button class="mini" data-vol="' + v.id + '" style="padding:0 5px">＋</button>' +
        '<button class="mini" data-vol-del="' + v.id + '" style="padding:0 5px">×</button></div>';
      html += chapters.map(function (d) { return nodeHtml(d, 'child'); }).join('');
    });
    var loose = b.docs.filter(function (d) { return d.type === 'chapter' && !d.vol && (!q || d.title.toLowerCase().indexOf(q) >= 0); }).sort(byOrder);
    if (loose.length || !q) {
      html += '<div class="doc-group-title"><span class="grow">' + ((b.volumes || []).length ? '未分卷章节' : '章节') + '</span>' +
        '<button class="mini" data-add="chapter" style="padding:0 5px">＋</button></div>';
      html += loose.map(function (d) { return nodeHtml(d, ''); }).join('');
    }
    box.innerHTML = html || '<div class="dim" style="padding:10px">没有匹配的文件</div>';
  }

  function nodeHtml(d, cls) {
    return '<div class="doc-node ' + cls + (d.id === A.state.activeDocId ? ' active' : '') + '" data-doc="' + d.id + '">' +
      '<span class="dot"></span><span class="nm">' + A.esc(d.title) + '</span>' +
      '<button class="del" data-del="' + d.id + '" title="删除">×</button></div>';
  }

  function newDocDialog(type, vol) {
    var b = A.activeBook(); if (!b) return;
    var labels = { setting: '设定', character: '角色', knowledge: '知识库', outline: '大纲', chapter: '章节', note: '笔记' };
    var volHtml = type === 'chapter' && (b.volumes || []).length
      ? '<div class="field"><label>放入分卷</label><select id="ndVol"><option value="">未分卷</option>' +
        b.volumes.map(function (v) { return '<option value="' + v.id + '"' + (v.id === vol ? ' selected' : '') + '>' + A.esc(v.title) + '</option>'; }).join('') + '</select></div>'
      : '<input id="ndVol" type="hidden" value="' + A.esc(vol || '') + '">';
    A.modal({ title: '新建' + labels[type], html:
      '<div class="field"><label>标题</label><input id="ndTitle" placeholder="' + (type === 'chapter' ? '第一章' : labels[type] + '名称') + '"></div>' + volHtml +
      '<div class="field"><label>初始内容</label><textarea id="ndContent" placeholder="可留空"></textarea></div>',
      buttons: [
        { label: '取消', onClick: function (c) { c(); } },
        { label: '创建', primary: true, onClick: function (c) {
          var d = A.newDoc(b.id, {
            type: type, title: A.el('ndTitle').value.trim() || labels[type], vol: A.el('ndVol').value,
            content: A.el('ndContent').value
          });
          A.invalidateWordCache(); A.save(); c(); openDoc(d.id);
        } }
      ] });
  }

  /* ---------- 正文版式应用 ---------- */
  function applyTypo() {
    var st = A.state.settings || {};
    var ed = A.el('editor');
    if (ed) {
      ed.dataset.font = st.fontFamily || 'serif';
      ed.style.fontSize = (Number(st.fontSize) || 17) + 'px';
      ed.style.lineHeight = String(Number(st.lineHeight) || 2.05);
    }
    var pw = Number(st.pageWidth);
    document.documentElement.style.setProperty('--paper-w', pw === 0 ? '100%' : (pw || 780) + 'px');
    var cp = A.el('chatPane');
    if (cp && window.innerWidth > 900) {
      var cw = Math.max(300, Math.min(640, Number(st.chatWidth) || 380));
      cp.style.width = cw + 'px';
    }
  }

  function typoModal() {
    var st = A.state.settings;
    var ff = st.fontFamily || 'serif';
    var fs = Number(st.fontSize) || 17;
    var lh = Number(st.lineHeight) || 2.05;
    var pw = st.pageWidth === 0 ? 0 : (Number(st.pageWidth) || 780);
    var cg = Number(st.chapterGoal) || 3000;
    A.modal({
      title: '写作版式与目标',
      html: '<div class="field"><label>正文字体</label><select id="tyFont">' +
        '<option value="serif"' + (ff === 'serif' ? ' selected' : '') + '>书卷宋体（默认 · 护眼沉浸）</option>' +
        '<option value="kaiti"' + (ff === 'kaiti' ? ' selected' : '') + '>手写楷体（温润古典）</option>' +
        '<option value="sans"' + (ff === 'sans' ? ' selected' : '') + '>现代黑体（清晰利落）</option>' +
        '</select></div>' +
        '<div class="field"><label>字号 (<span id="tyFsVal">' + fs + '</span>px)</label><input id="tyFs" type="range" min="14" max="22" step="1" value="' + fs + '"></div>' +
        '<div class="field"><label>行距 (<span id="tyLhVal">' + lh.toFixed(2) + '</span>)</label><input id="tyLh" type="range" min="1.6" max="2.4" step="0.05" value="' + lh + '"></div>' +
        '<div class="field"><label>纸张版心宽度</label><select id="tyPw">' +
        '<option value="680"' + (pw === 680 ? ' selected' : '') + '>窄版心（680px · 专注阅读）</option>' +
        '<option value="780"' + (pw === 780 ? ' selected' : '') + '>标准书页（780px · 推荐）</option>' +
        '<option value="920"' + (pw === 920 ? ' selected' : '') + '>宽版心（920px）</option>' +
        '<option value="0"' + (pw === 0 ? ' selected' : '') + '>铺满全宽</option>' +
        '</select></div>' +
        '<div class="field"><label>本章目标字数</label><input id="tyGoal" type="number" min="500" max="50000" step="500" value="' + cg + '"></div>',
      buttons: [
        { label: '恢复默认', onClick: function (c) {
          st.fontFamily = 'serif'; st.fontSize = 17; st.lineHeight = 2.05; st.pageWidth = 780; st.chapterGoal = 3000;
          A.save(); applyTypo(); updateCounts(); c(); A.toast('已恢复默认版式');
        } },
        { label: '完成', primary: true, onClick: function (c) { A.save(); c(); } }
      ],
      onMount: function (root) {
        var live = function () {
          st.fontFamily = A.el('tyFont').value;
          st.fontSize = Number(A.el('tyFs').value) || 17;
          st.lineHeight = Number(A.el('tyLh').value) || 2.05;
          st.pageWidth = Number(A.el('tyPw').value);
          st.chapterGoal = Math.max(500, Number(A.el('tyGoal').value) || 3000);
          A.el('tyFsVal').textContent = st.fontSize;
          A.el('tyLhVal').textContent = st.lineHeight.toFixed(2);
          applyTypo(); updateCounts();
        };
        ['tyFont', 'tyFs', 'tyLh', 'tyPw', 'tyGoal'].forEach(function (id) {
          var el = A.el(id); if (el) el.oninput = el.onchange = live;
        });
      }
    });
  }

  /* ---------- 正文编辑器 ---------- */
  function renderEditor() {
    var d = A.activeDoc(), ed = A.el('editor');
    // 切换文档/视图时清空撤销栈，避免把上一篇的旧内容撤到当前文档里
    undoStack = []; redoStack = []; prevValue = ''; editStartContent = null;
    applyTypo();
    if (!d) { renderedDocId = null; ed.value = ''; A.el('docTitle').value = ''; return; }
    renderedDocId = d.id;
    ed.value = d.content || '';
    prevValue = ed.value;
    ed.classList.toggle('indent', !!A.state.settings.indent);
    A.el('optIndent').checked = !!A.state.settings.indent;
    A.el('docTitle').value = d.title;
    A.el('docMeta').textContent = A.typeName(d.type) + ' · ' + A.fmtTime(d.updatedAt);
    A.el('summaryText').textContent = d.summary || '暂无概要';
    updateCounts();
    renderMarks();
  }

  function updateCounts() {
    var ed = A.el('editor'), n = A.chars(ed.value);
    A.el('wordCount').textContent = n + ' 字';
    A.el('edWordCount').textContent = n;
    var s = ed.selectionStart, e = ed.selectionEnd;
    A.el('selInfo').textContent = e > s ? '已选中 ' + (e - s) + ' 字' : '';
    // 本章目标字数进度条
    var goal = Math.max(100, Number(A.state.settings.chapterGoal) || 3000);
    var fill = A.el('goalFill'), gtxt = A.el('goalText');
    if (fill && gtxt) {
      var pct = Math.min(100, Math.round(n / goal * 100));
      fill.style.width = pct + '%';
      fill.classList.toggle('done', n >= goal);
      gtxt.textContent = n + '/' + goal;
    }
    // 全书进度：章节总数 + 当前章在全书中的序号（字数走缓存，不再每次遍历全书）
    var b = A.activeBook(), prog = A.el('bookProgress');
    if (b && prog) {
      var chapters = b.docs.filter(function (d) { return d.type === 'chapter'; });
      var total = A.bookWordCache(b).chapterTotal;
      var idx = 0;
      for (var i = 0; i < chapters.length; i++) { if (chapters[i].id === A.state.activeDocId) { idx = i + 1; break; } }
      prog.textContent = '全书 ' + total + ' 字 · ' + (idx || '-') + '/' + chapters.length + ' 章';
    } else if (prog) prog.textContent = '';
  }

  function selectionOrAll() {
    var ed = A.el('editor');
    return ed.selectionEnd > ed.selectionStart ? ed.value.slice(ed.selectionStart, ed.selectionEnd) : ed.value;
  }
  A.selectionOrAll = selectionOrAll;

  // opts.noSnapshot：自动续写整轮合并成一次快照，避免每段都 push 一份全文
  function insertAtCursor(text, replace, opts) {
    var ed = A.el('editor');
    if (!text) return;
    var s = ed.selectionStart, e = ed.selectionEnd;
    var before = ed.value;
    ed.value = before.slice(0, s) + text + before.slice(e);
    prevValue = ed.value;
    ed.focus(); ed.selectionStart = ed.selectionEnd = s + text.length;
    var d = A.activeDoc();
    if (d) {
      d.content = ed.value;
      if (!(opts && opts.noSnapshot)) A.snapshotDoc(d, before);
      A.updateWordCache(d);
      A.save(); updateCounts(); renderDocTree();
    }
  }
  A.insertAtCursor = insertAtCursor;

  function pushUndo(prev) {
    undoStack.push(prev);
    if (undoStack.length > 60) undoStack.shift();
    redoStack = [];
  }

  function formatText(mode) {
    var ed = A.el('editor'), s = ed.value;
    if (mode === 'blank' || mode === 'all') {
      s = s.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n');
    }
    if (mode === 'para' || mode === 'all') {
      s = s.replace(/\n(?=[^\n])/g, '\n\n').replace(/\n{3,}/g, '\n\n');
      s = s.replace(/^[ \t]+/gm, '');
    }
    if (mode === 'punct' || mode === 'all') {
      s = s.replace(/([\u4e00-\u9fa5])\s*,\s*/g, '$1，').replace(/([\u4e00-\u9fa5])\s*\.\s*/g, '$1。')
        .replace(/([\u4e00-\u9fa5])\s*;\s*/g, '$1；').replace(/([\u4e00-\u9fa5])\s*:\s*/g, '$1：')
        .replace(/([\u4e00-\u9fa5])\s*!\s*/g, '$1！').replace(/([\u4e00-\u9fa5])\s*\?\s*/g, '$1？');
    }
    if (s !== ed.value) {
      var before = ed.value;
      pushUndo(before); ed.value = s; prevValue = s;
      var d = A.activeDoc(); if (d) { d.content = s; A.snapshotDoc(d, before); A.updateWordCache(d); A.save(); }
      updateCounts(); A.toast('排版完成');
    } else A.toast('没有需要调整的地方');
  }

  /* ---------- 高亮标注 ---------- */
  function renderMarks() {
    var d = A.activeDoc(), bar = A.el('markBar');
    var marks = (d && d.marks) || [];
    bar.hidden = !highlightOn;
    A.el('markInfo').textContent = highlightOn ? marks.length + ' 处标注' : '';
    if (!highlightOn) return;
    bar.innerHTML = '<button class="mini" id="btnAddMark">＋ 标记选中文字</button>' +
      marks.map(function (m) {
        return '<button class="mark-chip" data-mark="' + m.id + '" style="border-left-color:' + m.color + '" title="点击定位">' + A.esc(m.text.slice(0, 14)) + '</button>';
      }).join('') +
      (marks.length ? '<button class="mini" id="btnClearMarks">清空标注</button>' : '');
    var add = A.el('btnAddMark');
    if (add) add.onclick = function () {
      var ed = A.el('editor');
      if (ed.selectionEnd <= ed.selectionStart) { A.toast('请先在正文里选中一段文字', true); return; }
      var text = ed.value.slice(ed.selectionStart, ed.selectionEnd);
      d.marks.push({ id: A.uid(), start: ed.selectionStart, end: ed.selectionEnd, text: text, color: COLORS[d.marks.length % COLORS.length] });
      A.save(); renderMarks();
    };
    A.$$('[data-mark]', bar).forEach(function (b) {
      b.onclick = function () {
        var m = d.marks.find(function (x) { return x.id === b.dataset.mark; }); if (!m) return;
        var ed = A.el('editor'); ed.focus();
        if (m.text && ed.value.slice(m.start, m.end) !== m.text) {
          var pos = ed.value.indexOf(m.text);
          if (pos >= 0) { m.start = pos; m.end = pos + m.text.length; A.save(); }
          else { A.toast('该标注对应的原文已被修改或删除', true); return; }
        }
        try { ed.setSelectionRange(m.start, m.end); } catch (e) { /* noop */ }
      };
    });
    var clr = A.el('btnClearMarks');
    if (clr) clr.onclick = function () { d.marks = []; A.save(); renderMarks(); };
  }

  /* ---------- 对话区 ---------- */
  function renderPromptSelect() {
    var sel = A.el('promptSelect'); if (!sel) return;
    var opts = [{ id: 'p_ask', name: '自由提问（对话默认）' }]
      .concat(A.templatesByGroup('paper').filter(function (t) { return t.id !== 'p_ask'; }))
      .concat(A.templatesByGroup('ai'));
    sel.innerHTML = opts.map(function (t) {
      return '<option value="' + A.esc(t.id) + '">' + A.esc(t.name) + '</option>';
    }).join('');
  }

  function renderCtx() {
    var refs = A.getContextRefs().concat(tempRefs);
    var total = refs.reduce(function (n, r) { return n + A.chars(r.content); }, 0);
    A.el('ctxCount').textContent = '总计: ' + total + '字 (' + refs.length + '个片段)';
    A.el('ctxChips').innerHTML = refs.map(function (r, i) {
      return '<span class="chip" title="' + A.esc(r.title) + '">' + A.esc(r.title) + '<b data-unref="' + i + '">×</b></span>';
    }).join('');
    A.$$('[data-unref]', A.el('ctxChips')).forEach(function (b) {
      b.onclick = function () {
        var i = Number(b.dataset.unref), docs = A.getContextRefs();
        if (i < docs.length) {
          var bk = A.activeBook(); bk.refs = bk.refs.filter(function (id) { return id !== docs[i].id; });
        } else tempRefs.splice(i - docs.length, 1);
        A.save(); renderCtx();
      };
    });
  }
  A.onRefsChanged = renderCtx;

  function renderChat() {
    var c = A.activeChat(), box = A.el('chatLog');
    var mode = A.state.chatMode || 'chat';
    A.$('#btnModeMenu').firstChild.textContent = ({ chat: '对话', write: '代写', workflow: '工作流' }[mode] || '对话') + ' ▾';
    A.$$('#modeMenu button').forEach(function (b) {
      b.classList.toggle('active', b.dataset.mode === mode);
      var sp = A.$('span', b); if (sp) sp.textContent = b.dataset.mode === mode ? '✓' : '';
    });
    if (!c || !c.messages.length) {
      box.innerHTML = '<div class="chat-empty"><div class="bubble">✦</div><div>' +
        (mode === 'chat' ? '有什么问题直接问，比如「人物设定怎么改」' :
         mode === 'write' ? '把细纲或要求写下来，结果可直接插入正文' : '多步串行生成，请到顶部「工作流」页执行') +
        '</div><div class="dim small">每次请求会带上当前章节与 @关联内容</div></div>';
      return;
    }
    box.innerHTML = c.messages.map(function (m) {
      return '<div class="msg ' + (m.role === 'user' ? 'user' : '') + '"><div class="msg-role">' +
        (m.role === 'user' ? '我' : 'AI') + ' · ' + A.fmtTime(m.ts) + '</div><div class="msg-body">' + A.esc(m.content) + '</div></div>';
    }).join('');
    box.scrollTop = box.scrollHeight;
  }
  A.renderChat = renderChat;

  function collectFields(t) {
    return new Promise(function (resolve) {
      var fields = t.fields || [];
      if (!fields.length) { resolve({}); return; }
      var html = A.fieldsHtml(fields, {}, selectionOrAll());
      var settled = false;
      var finish = function (v) { if (settled) return; settled = true; resolve(v); };
      A.modal({ title: '「' + t.name + '」参数', html: html,
        onClose: function () { finish(null); },
        buttons: [
          { label: '取消', onClick: function (c) { finish(null); c(); } },
          { label: '运行', primary: true, onClick: function (c, root) {
            var v = A.fieldsRead(root, fields);
            var miss = fields.filter(function (f) { return f.required && !(v[f.key] || '').trim(); });
            if (miss.length) {
              A.toast('请先填写「' + miss[0].label + '」', true);
              var el = A.$$('[data-k]', root).find(function (i) { return i.dataset.k === miss[0].key; });
              if (el) el.focus();
              return; // 不关弹窗，让用户补完
            }
            finish(v); c();
          } }
        ] });
    });
  }

  async function send() {
    var mode = A.state.chatMode || 'chat';
    if (mode === 'workflow') { A.showView('flow'); A.toast('在工作流页选好步骤后开始执行'); return; }
    var input = A.el('aiInput').value.trim();
    var tid = A.el('promptSelect').value;
    var t = A.template(tid);
    var chat = A.activeChat();
    var ctxText = selectionOrAll();

    if (tid === 'p_ask' && !input) { A.toast('先写点什么再发送', true); return; }
    var values = t && t.id !== 'p_ask' ? await collectFields(t) : {};
    if (values === null) return;

    var NEED_TEXT = { p_continue: 1, p_rewrite: 1, p_expand: 1, p_polish: 1, p_review: 1, p_deslop: 1, p_check: 1, p_summary: 1 };
    var prompt, attachedText = '';
    if (t && t.id !== 'p_ask') {
      values = values || {};
      prompt = t.build(values, { question: input, text: ctxText });
      if (input) prompt += '\n\n补充要求：' + input;
      if (NEED_TEXT[t.id] && ctxText.trim()) {
        prompt += '\n\n--- 待处理正文 ---\n' + ctxText;
        attachedText = ctxText;
      } else if (values.text && values.text.trim()) {
        attachedText = values.text;
      }
    } else {
      prompt = input;
      if (mode === 'write' && ctxText.trim()) {
        attachedText = ctxText.slice(0, 8000);
        prompt += '\n\n--- 当前正文（供参考）---\n' + attachedText;
      }
    }

    if (chat) chat.messages.push({
      role: 'user',
      content: (input || (t ? t.name : '提问')) + (attachedText ? '\n\n[附带正文 ' + A.chars(attachedText) + ' 字]' : ''),
      ts: A.now()
    });
    renderChat();
    A.el('aiInput').value = '';
    A.autoGrowFit(A.el('aiInput'));

    var history = mode === 'chat' && chat ? chat.messages.slice(-10, -1).map(function (m) {
      return { role: m.role, content: m.content };
    }) : [];

    var result = await A.runAI({
      prompt: prompt, history: history,
      refs: A.getContextRefs().concat(tempRefs),
      outputEl: A.el('aiOutput'), statusEl: A.el('outStatus'),
      sendBtn: A.el('btnSend'), stopBtn: A.el('btnStop')
    });
    if (result && chat) {
      chat.messages.push({ role: 'assistant', content: result.slice(0, 4000), ts: A.now() });
      if (chat.messages.length > 40) chat.messages.splice(0, chat.messages.length - 40);
      chat.title = (chat.messages[0].content || '对话').slice(0, 18);
      A.save(); renderChat();
    }
  }
  A.sendChat = send;

  /* ---------- 顶部 AI 工具 ---------- */
  function runPaperTool(id) {
    var text = selectionOrAll();
    if (!text.trim()) { A.toast('正文是空的，先写点内容', true); return; }
    var map = { split: 'split', review: 'p_review', deslop: 'p_deslop', check: 'p_check' };
    var tpl = A.template(map[id]); if (!tpl) return;
    var prompt = id === 'split'
      ? tpl.build({ text: text })
      : tpl.build({}) + '\n\n--- 待处理正文 ---\n' + text;
    A.runAI({
      prompt: prompt,
      outputEl: A.el('aiOutput'), statusEl: A.el('outStatus'),
      sendBtn: A.el('btnSend'), stopBtn: A.el('btnStop'),
      onDone: function () { A.toast('结果已放到右侧输出区，可替换选中或存为文档'); }
    });
  }

  /* ---------- 概要 ---------- */
  async function summarizeCurrent() {
    var d = A.activeDoc(); if (!d) return;
    var text = d.content;
    if (!text.trim()) { A.toast('这一章还是空的', true); return; }
    await A.runAI({
      prompt: A.template('p_summary').build({}), text: text, maxTokens: 300,
      outputEl: A.el('aiOutput'), statusEl: A.el('outStatus'), sendBtn: A.el('btnSend'), stopBtn: A.el('btnStop'),
      onDone: function (r) { d.summary = r.trim(); A.save(); A.el('summaryText').textContent = d.summary; A.toast('概要已更新'); }
    });
  }

  var summaryAbort = null;
  async function summarizeAll() {
    var btn = A.el('btnSummaryAll');
    if (summaryAbort) {
      summaryAbort.abort(); summaryAbort = null;
      if (btn) btn.textContent = '批量概要';
      A.el('outStatus').textContent = '已停止批量生成';
      return;
    }
    var b = A.activeBook(); if (!b) return;
    var docs = b.docs.filter(function (d) { return d.type === 'chapter' && d.content.trim() && !d.summary; });
    if (!docs.length) { A.toast('没有需要生成概要的章节'); return; }
    if (!A.ensureProvider()) return;
    summaryAbort = new AbortController();
    var ctrl = summaryAbort;
    for (var i = 0; i < docs.length; i++) {
      if (ctrl.signal.aborted) break;
      if (btn) btn.textContent = '停止 ' + (i + 1) + '/' + docs.length;
      try {
        var r = await A.llm.chat({
          provider: A.activeProvider(), stream: false, maxTokens: 300,
          signal: ctrl.signal,
          messages: A.llm.buildMessages({ prompt: A.template('p_summary').build({}), text: docs[i].content.slice(0, 12000) })
        });
        docs[i].summary = r.content.trim();
        A.save();
      } catch (e) {
        if (ctrl.signal.aborted) break;
        A.toast('第 ' + (i + 1) + ' 章失败：' + e.message, true); break;
      }
    }
    summaryAbort = null;
    if (btn) btn.textContent = '批量概要';
    renderEditor();
    A.toast(ctrl.signal.aborted ? '批量概要已停止' : '批量概要完成');
  }

  /* ---------- 自动续写到目标字数 ---------- */
  var autoWriting = false, autoAbort = null;
  function setAutoWriteLabel(running) {
    var btn = A.el('btnAutoWrite'); if (!btn) return;
    btn.classList.toggle('running', !!running);
    var sp = btn.querySelector('span');
    if (sp) sp.textContent = running ? '停止续写' : '自动续写';
    else btn.textContent = running ? '停止续写' : '自动续写';
  }
  function stopAutoWrite() {
    if (!autoWriting) return;
    autoWriting = false;
    if (autoAbort) { try { autoAbort.abort(); } catch (e) {} autoAbort = null; }
    setAutoWriteLabel(false);
    A.el('outStatus').textContent = '已停止自动续写';
  }
  A.stopAutoWrite = stopAutoWrite;
  A.runAutoWrite = runAutoWrite; // 暴露便于调试 / 自动化，正常入口仍是顶部按钮

  function autoWriteDialog() {
    if (autoWriting) { stopAutoWrite(); return; }
    var d = A.activeDoc();
    if (!d) { A.toast('先打开一个章节', true); return; }
    if (!A.chars(d.content)) { A.toast('这一章还是空的，先写个开头或用黄金开篇', true); return; }
    if (!A.ensureProvider()) return;
    A.modal({
      title: '自动续写到目标字数',
      html: '<div class="muted" style="margin-bottom:10px">反复调用续写，每段自动带上最新正文，直到达到目标字数。可随时点顶部按钮停止，已写内容会保留。</div>' +
        '<div class="field"><label>目标字数（本章）</label><input id="awTarget" type="number" min="100" max="100000" step="500" value="' + (Math.max(2000, Math.ceil(A.chars(d.content) / 1000) * 1000 + 2000)) + '"></div>' +
        '<div class="field"><label>每段字数</label><select id="awPer"><option>500</option><option selected>1000</option><option>2000</option><option>3000</option></select></div>' +
        '<div class="field"><label>走向要求</label><textarea id="awHint" placeholder="可选：接下来要发生什么，越具体越稳"></textarea></div>',
      buttons: [
        { label: '取消', onClick: function (c) { c(); } },
        { label: '开始续写', primary: true, onClick: function (c, root) {
          var target = Number(A.el('awTarget').value) || 0;
          var per = Number(A.el('awPer').value) || 1000;
          var hint = A.el('awHint').value.trim();
          c();
          if (target < 100) { A.toast('目标字数至少 100', true); return; }
          runAutoWrite(target, per, hint);
        } }
      ]
    });
  }

  async function runAutoWrite(target, per, hint) {
    autoWriting = true;
    setAutoWriteLabel(true);
    var status = A.el('outStatus');
    var ed = A.el('editor');
    var d = A.activeDoc();
    var start = A.chars(ed.value);
    var startContent = ed.value;          // 整轮续写只存一份快照：改动之前的正文
    var maxRounds = Math.max(3, Math.min(60, Math.ceil((target - start) / per) + 5));
    var tpl = A.template('p_continue');
    var written = 0, rounds = 0, stalled = 0, failed = false;

    while (autoWriting && rounds < maxRounds) {
      var cur = A.chars(ed.value);
      if (cur >= target) break;
      rounds++;
      autoAbort = new AbortController();
      var remain = target - cur;
      var thisPer = Math.min(per, Math.max(200, remain));
      status.textContent = '自动续写 ' + rounds + '/' + maxRounds + ' 段 · ' + cur + '/' + target + ' 字';
      var prompt = tpl.build({ words: String(thisPer), hint: hint }) +
        '\n\n当前已写 ' + cur + ' 字，目标 ' + target + ' 字，本段写约 ' + thisPer + ' 字。不要写章节总结，只输出正文。';
      var tail = ed.value.slice(-8000);
      try {
        var r = await A.llm.chat({
          provider: A.activeProvider(), stream: false, signal: autoAbort.signal,
          maxTokens: Math.min(12000, Math.max(512, Math.round(thisPer * 2.2))),
          messages: A.llm.buildMessages({
            prompt: prompt, text: tail, refs: A.getContextRefs().concat(tempRefs),
            system: A.state.settings.systemPrompt
          })
        });
        if (!autoWriting || (r && r.aborted)) break;
        var add = (r.content || '').trim();
        if (!add) { stalled++; if (stalled >= 2) break; else continue; }
        stalled = 0;
        // 追加到正文末尾；每段不单独留快照，整轮结束统一存一份
        ed.selectionStart = ed.selectionEnd = ed.value.length;
        insertAtCursor('\n\n' + add, false, { noSnapshot: true });
        written += A.chars(add);
      } catch (e) {
        if (!autoWriting) break;
        failed = true;
        A.toast('自动续写中断：' + String(e.message || e).slice(0, 100), true);
        break;
      }
    }
    var stopped = !autoWriting;
    autoWriting = false; autoAbort = null;
    if (written > 0 && d) { A.snapshotDoc(d, startContent); A.save(); }
    setAutoWriteLabel(false);
    var finalN = A.chars(ed.value);
    var tail = ' · 新增 ' + written + ' 字，共 ' + finalN + ' 字';
    var label = failed ? '自动续写中断' : (stopped ? '自动续写已停止' : '自动续写完成');
    status.textContent = label + tail;
    A.toast((failed ? '中断，已保留' : (stopped ? '已停止，保留' : '自动续写完成：新增')) + written + ' 字', failed);
  }

  /* ---------- 时光机 / 历史对话 ---------- */
  function timeMachine() {
    var d = A.activeDoc(); if (!d) return;
    var hist = (d.history || []).slice().reverse();
    var html = '<div class="muted" style="margin-bottom:10px">每次编辑会自动留快照（最多 25 条）。点「恢复」把正文退回该版本。</div>' +
      (hist.length ? hist.map(function (h, i) {
        return '<div class="hist-item"><div class="ht"><span>' + A.fmtTime(h.ts) + ' · ' + A.chars(h.content) + ' 字</span><span class="grow"></span>' +
          '<button class="mini" data-view="' + i + '">查看</button><button class="mini" data-restore="' + i + '">恢复</button></div>' +
          '<pre>' + A.esc(h.content.slice(0, 180)) + '</pre></div>';
      }).join('') : '<div class="muted">还没有快照。编辑正文或点下面的按钮手动存一份。</div>');
    A.modal({ title: '时光机 · ' + d.title, wide: true, html: html, buttons: [
      { label: '存一份当前快照', onClick: function (c) {
        d.history = d.history || []; d.history.push({ ts: A.now(), content: d.content, title: d.title });
        if (d.history.length > 25) d.history.shift(); A.save(); c(); A.toast('快照已保存');
      } },
      { label: '关闭', onClick: function (c) { c(); } }
    ], onMount: function (root, close) {
      A.$$('[data-view]', root).forEach(function (b) {
        b.onclick = function () {
          var h = hist[Number(b.dataset.view)];
          A.modal({ title: '快照 · ' + A.fmtTime(h.ts), wide: true,
            html: '<div class="tool-output tall">' + A.esc(h.content) + '</div>' });
        };
      });
      A.$$('[data-restore]', root).forEach(function (b) {
        b.onclick = async function () {
          if (!await A.confirm('用这个版本覆盖当前正文？当前内容会先自动留一份快照。')) return;
          d.history.push({ ts: A.now(), content: d.content, title: d.title });
          d.content = hist[Number(b.dataset.restore)].content;
          A.updateWordCache(d);
          A.touchDoc(d, false); A.save(); close(); renderEditor(); A.toast('已恢复');
        };
      });
    } });
  }

  function chatHistory() {
    var b = A.activeBook(); if (!b) return;
    var html = b.chats.map(function (c) {
      return '<div class="list-row"><div class="grow"><b>' + A.esc(c.title) + '</b>' +
        '<div class="dim small">' + A.fmtTime(c.createdAt) + ' · ' + c.messages.length + ' 条 · ' + ({ chat: '对话', write: '代写', workflow: '工作流' }[c.mode] || '对话') + '</div></div>' +
        '<button class="mini" data-open="' + c.id + '">打开</button><button class="mini" data-del="' + c.id + '">删除</button></div>';
    }).join('') || '<div class="muted">还没有历史对话</div>';
    A.modal({ title: '历史对话', html: html, buttons: [{ label: '关闭', onClick: function (c) { c(); } }],
      onMount: function (root, close) {
        A.$$('[data-open]', root).forEach(function (btn) {
          btn.onclick = function () {
            b.activeChatId = btn.dataset.open;
            var c = b.chats.find(function (x) { return x.id === btn.dataset.open; });
            if (c) A.state.chatMode = c.mode;
            A.save(); close(); renderChat();
          };
        });
        A.$$('[data-del]', root).forEach(function (btn) {
          btn.onclick = function () {
            b.chats = b.chats.filter(function (x) { return x.id !== btn.dataset.del; });
            if (b.activeChatId === btn.dataset.del) b.activeChatId = b.chats.length ? b.chats[0].id : '';
            A.save(); close(); renderChat();
          };
        });
      } });
  }

  /* ---------- 导入 / 导出 ---------- */
  async function importIntoBook() {
    var b = A.activeBook(); if (!b) return;
    var files = await A.pickFiles('.txt,.md,text/plain,text/markdown', true);
    if (!files.length) return;
    var count = 0;
    for (var i = 0; i < files.length; i++) {
      var text = await A.readText(files[i]);
      A.splitByChapter(text).forEach(function (p) {
        A.newDoc(b.id, { type: 'chapter', title: p.title, content: p.content }); count++;
      });
    }
    A.invalidateWordCache(); A.save(true); renderAll(); A.toast('已导入 ' + count + ' 个章节');
  }

  function orderedBookBlocks(b) {
    var byOrder = function (x, y) { return (x.order || 0) - (y.order || 0); };
    var blocks = [], used = {};
    (b.volumes || []).forEach(function (v) {
      var chs = (b.docs || []).filter(function (q) { return q.type === 'chapter' && q.vol === v.id; }).sort(byOrder);
      if (!chs.length) return;
      blocks.push({ heading: v.title, level: 1, text: '' });
      chs.forEach(function (q) { used[q.id] = 1; blocks.push({ heading: q.title, level: 2, text: q.content, doc: q }); });
    });
    var loose = (b.docs || []).filter(function (q) { return q.type === 'chapter' && !used[q.id]; }).sort(byOrder);
    loose.forEach(function (q) { blocks.push({ heading: q.title, level: 2, text: q.content, doc: q }); });
    return blocks;
  }
  A.orderedBookBlocks = orderedBookBlocks;

  function orderedBookChapters(b) {
    return orderedBookBlocks(b).filter(function (x) { return x.doc; }).map(function (x) { return x.doc; });
  }

  function exportMenu(x, y) {
    var b = A.activeBook(), d = A.activeDoc(); if (!b) return;
    A.popMenu(x, y, [
      { label: '当前章节 TXT', onClick: function () { A.download(d.title + '.txt', d.content); } },
      { label: '当前章节 Word(.docx)', onClick: function () {
        A.download(d.title + '.docx', A.docxBlob(d.title, [{ text: d.content }]));
      } },
      { label: '当前章节 Word 兼容(.doc)', onClick: function () { A.download(d.title + '.doc', A.wordHtml(d.title, d.content), 'application/msword'); } },
      { label: '全书 TXT', onClick: function () { A.exportBookTxt(b.id); } },
      { label: '全书 Word(.docx)', onClick: function () {
        var blocks = orderedBookBlocks(b);
        var chCount = blocks.filter(function (x) { return x.level === 2; }).length;
        A.download(b.title + '.docx', A.docxBlob(b.title, blocks, { toc: chCount >= 2 }));
      } },
      { label: '全书 Word 兼容(.doc)', onClick: function () {
        var all = orderedBookBlocks(b).map(function (x) {
          return x.level === 1
            ? '<h2>' + A.esc(x.heading) + '</h2>'
            : '<h3>' + A.esc(x.heading) + '</h3>' + A.paras(x.text);
        }).join('');
        A.download(b.title + '.doc', A.wordHtml(b.title, '<h1>' + A.esc(b.title) + '</h1>' + all), 'application/msword');
      } },
      { label: '全书 Markdown', onClick: function () {
        var body = orderedBookBlocks(b).map(function (x) {
          return x.level === 1 ? '## ' + x.heading : '### ' + x.heading + '\n\n' + x.text;
        }).join('\n\n');
        var md = '# ' + b.title + '\n\n' + (b.intro ? b.intro + '\n\n' : '') + body;
        A.download(b.title + '.md', md, 'text/markdown;charset=utf-8');
      } },
      { label: '全部数据备份 JSON', onClick: function () { A.exportBackup(); } }
    ]);
  }

  function findReplaceModal() {
    var b = A.activeBook(); if (!b) { A.toast('请先打开一部作品', true); return; }
    flush();
    var html =
      '<div class="field"><label>查找内容</label><input id="frFind" placeholder="例如：旧人名 / 地名"></div>' +
      '<div class="field"><label>替换为</label><input id="frRep" placeholder="留空表示删除匹配词"></div>' +
      '<div class="field"><label>范围</label><select id="frScope"><option value="book">全书所有章节</option><option value="all">全书所有文档（含设定/大纲）</option><option value="cur">仅当前文档</option></select></div>' +
      '<div id="frPreview" class="muted" style="max-height:180px;overflow:auto;line-height:1.8;margin-top:8px">输入查找内容后自动统计命中情况。</div>';
    function getTargets(scope) {
      if (scope === 'cur') { var cur = A.activeDoc(); return cur ? [cur] : []; }
      if (scope === 'book') return orderedBookChapters(b);
      return b.docs || [];
    }
    A.modal({
      title: '全书查找与替换 · ' + b.title,
      wide: true,
      html: html,
      buttons: [
        { label: '关闭', onClick: function (c) { c(); } },
        { label: '全部替换', primary: true, onClick: async function (c) {
          var needle = A.el('frFind').value;
          var rep = A.el('frRep').value;
          var scope = A.el('frScope').value;
          if (!needle) { A.toast('请先输入查找内容', true); return; }
          var targets = getTargets(scope);
          var hits = 0, docHits = 0;
          targets.forEach(function (d) {
            if (!d.content || d.content.indexOf(needle) < 0) return;
            var n = d.content.split(needle).length - 1;
            if (n > 0) { hits += n; docHits++; }
          });
          if (!hits) { A.toast('没有找到匹配内容'); return; }
          if (!await A.confirm('将在 ' + docHits + ' 个文档中替换共 ' + hits + ' 处（每个修改的文档都会自动留一份时光机快照）。确定继续？')) return;
          targets.forEach(function (d) {
            if (!d.content || d.content.indexOf(needle) < 0) return;
            A.snapshotDoc(d, d.content);
            d.content = d.content.split(needle).join(rep);
            A.updateWordCache(d, b);
          });
          A.save(true); c(); renderEditor();
          A.toast('已替换 ' + docHits + ' 个文档中的 ' + hits + ' 处');
        } }
      ],
      onMount: function (root) {
        var upd = function () {
          var needle = A.el('frFind', root).value;
          var scope = A.el('frScope', root).value;
          var box = A.el('frPreview', root);
          if (!needle) { box.textContent = '输入查找内容后自动统计命中情况。'; return; }
          var rows = [], total = 0;
          getTargets(scope).forEach(function (d) {
            if (!d.content) return;
            var n = d.content.split(needle).length - 1;
            if (n > 0) { total += n; rows.push(A.esc(d.title) + '（' + n + ' 处）'); }
          });
          box.innerHTML = total
            ? '<b>共命中 ' + total + ' 处（' + rows.length + ' 个文档）：</b><br>' + rows.slice(0, 30).join(' · ') + (rows.length > 30 ? ' …等' : '')
            : '未找到匹配内容。';
        };
        A.el('frFind', root).addEventListener('input', upd);
        A.el('frScope', root).addEventListener('change', upd);
      }
    });
  }

  /* ---------- 工具箱用的本机文件处理 ---------- */
  A.localMergeChapters = function () {
    var b = A.activeBook();
    if (!b) return '请先打开一部作品。';
    var chapters = orderedBookChapters(b);
    if (!chapters.length) return '这部作品还没有章节。';
    var text = chapters.map(function (d) { return d.title + '\n\n' + d.content; }).join('\n\n\n');
    A.download(b.title + '-合并.txt', text);
    return '已合并 ' + chapters.length + ' 个章节并下载。\n\n' + text.slice(0, 1200);
  };

  A.localSplitChapters = function (text, perPack) {
    text = text || selectionOrAll();
    var parts = A.splitByChapter(text);
    if (parts.length < 2) return '没有识别到「第X章 / 第X回」这类标题，未做拆分。可先复制正文到输入框再试。';
    var pack = Number(perPack) || 1;
    if (pack === 1) {
      var out = '识别到 ' + parts.length + ' 个章节：\n\n' + parts.map(function (p, i) { return (i + 1) + '. ' + p.title + '（' + A.chars(p.content) + ' 字）'; }).join('\n');
      return out + '\n\n提示：在编辑器里用「导入」选择该 TXT，会自动按章节建成多个文档；也可以把每包章数改成 5 / 10 / 20 直接打包下载。';
    }
    for (var i = 0; i < parts.length; i += pack) {
      var group = parts.slice(i, i + pack);
      A.download('章节包-' + (Math.floor(i / pack) + 1) + '.txt', group.map(function (p) { return p.title + '\n\n' + p.content; }).join('\n\n\n'));
    }
    return '已按每包 ' + pack + ' 章下载 ' + Math.ceil(parts.length / pack) + ' 个 TXT 文件。';
  };

  A.localRangeExport = function (from, to) {
    var b = A.activeBook();
    if (!b) return '请先打开一部作品。';
    var chapters = orderedBookChapters(b);
    var a = Math.max(1, Number(from) || 1), z = Math.min(chapters.length, Number(to) || chapters.length);
    if (!chapters.length || a > z) return '章节区间无效（当前共 ' + chapters.length + ' 章）。';
    var text = chapters.slice(a - 1, z).map(function (d) { return d.title + '\n\n' + d.content; }).join('\n\n\n');
    A.download(b.title + '-第' + a + '至' + z + '章.txt', text);
    return '已导出第 ' + a + ' 至 ' + z + ' 章（共 ' + (z - a + 1) + ' 章）。\n\n' + text.slice(0, 1200);
  };

  /* ---------- 事件绑定 ---------- */
  function bindEditor() {
    var ed = A.el('editor');

    A.el('btnBack').onclick = function () { flush(); A.save(); A.showView('shelf'); };
    A.el('btnRefresh').onclick = function () { renderAll(); A.toast('已重新载入'); };
    A.el('btnUndo').onclick = function () {
      if (!undoStack.length) { A.toast('没有可撤销的操作'); return; }
      redoStack.push(ed.value); ed.value = undoStack.pop(); prevValue = ed.value;
      var d = A.activeDoc(); if (d) { d.content = ed.value; A.updateWordCache(d); A.save(); updateCounts(); }
    };
    A.el('btnRedo').onclick = function () {
      if (!redoStack.length) { A.toast('没有可重做的操作'); return; }
      undoStack.push(ed.value); ed.value = redoStack.pop(); prevValue = ed.value;
      var d = A.activeDoc(); if (d) { d.content = ed.value; A.updateWordCache(d); A.save(); updateCounts(); }
    };

    var typingTimer = null;
    ed.addEventListener('input', function () {
      var nowTs = A.now();
      if (editStartContent === null) editStartContent = prevValue;
      if (nowTs - lastUndoPush > 1000 || Math.abs(ed.value.length - prevValue.length) > 30) {
        pushUndo(prevValue);
        lastUndoPush = nowTs;
      }
      prevValue = ed.value;
      var d = A.activeDoc(); if (!d) return;
      d.content = ed.value;
      A.updateWordCache(d);
      updateCounts();
      clearTimeout(typingTimer);
      typingTimer = setTimeout(function () {
        if (A.now() - lastSnapshot > 60000) {
          A.snapshotDoc(d, editStartContent == null ? d.content : editStartContent);
          lastSnapshot = A.now();
        } else A.touchDoc(d, false);
        editStartContent = null;
        A.save();
        A.el('autosaveHint').textContent = '已保存 ' + A.fmtTime().slice(-5);
      }, 700);
    });
    ed.addEventListener('mouseup', function () { lastSel = [ed.selectionStart, ed.selectionEnd]; updateCounts(); });
    ed.addEventListener('keyup', updateCounts);
    ed.addEventListener('blur', flush);

    A.el('docTitle').oninput = function () {
      var d = A.activeDoc(); if (!d) return;
      d.title = this.value; A.touchDoc(d, false); A.save(); renderDocTree();
    };
    A.el('optIndent').onchange = function () {
      A.state.settings.indent = this.checked; ed.classList.toggle('indent', this.checked); A.save();
    };
    A.el('docSearch').oninput = renderDocTree;

    A.el('docTree').onclick = function (e) {
      var del = e.target.closest('[data-del]');
      if (del) {
        e.stopPropagation();
        var b = A.activeBook();
        A.confirm('删除这个文档？').then(function (ok) {
          if (!ok) return;
          b.docs = b.docs.filter(function (d) { return d.id !== del.dataset.del; });
          b.refs = (b.refs || []).filter(function (id) { return id !== del.dataset.del; });
          if (A.state.activeDocId === del.dataset.del) {
            A.state.activeDocId = b.docs.length ? b.docs[0].id : '';
            undoStack = []; redoStack = [];
          }
          A.invalidateWordCache(); A.save(); renderAll();
        });
        return;
      }
      var add = e.target.closest('[data-add]');
      if (add) { e.stopPropagation(); newDocDialog(add.dataset.add, ''); return; }
      var volAdd = e.target.closest('[data-vol]');
      if (volAdd) { e.stopPropagation(); newDocDialog('chapter', volAdd.dataset.vol); return; }
      var volDel = e.target.closest('[data-vol-del]');
      if (volDel) {
        e.stopPropagation();
        var bk = A.activeBook();
        A.confirm('删除分卷？章节会移到未分卷。').then(function (ok) {
          if (!ok) return;
          bk.volumes = bk.volumes.filter(function (v) { return v.id !== volDel.dataset.volDel; });
          bk.docs.forEach(function (d) { if (d.vol === volDel.dataset.volDel) d.vol = ''; });
          A.save(); renderDocTree();
        });
        return;
      }
      var node = e.target.closest('[data-doc]');
      if (node) openDoc(node.dataset.doc);
    };

    A.el('docTree').oncontextmenu = function (e) {
      var b = A.activeBook(); if (!b) return;
      var vh = e.target.closest('[data-vol-head]');
      if (vh) {
        e.preventDefault();
        var vol = (b.volumes || []).find(function (v) { return v.id === vh.dataset.volHead; });
        if (!vol) return;
        A.popMenu(e.clientX, e.clientY, [
          { label: '重命名分卷', onClick: async function () {
            var n = await A.prompt('重命名分卷', '分卷名', vol.title);
            if (n) { vol.title = n; A.save(); renderDocTree(); }
          } }
        ]);
        return;
      }
      var node = e.target.closest('[data-doc]');
      if (!node) return;
      e.preventDefault();
      var doc = b.docs.find(function (d) { return d.id === node.dataset.doc; });
      if (!doc) return;
      var siblings = b.docs.filter(function (d) { return d.type === doc.type && (doc.type !== 'chapter' || (d.vol || '') === (doc.vol || '')); })
        .sort(function (x, y) { return (x.order || 0) - (y.order || 0); });
      var idx = siblings.indexOf(doc);
      var items = [
        { label: '重命名', onClick: async function () {
          var n = await A.prompt('重命名文档', '新标题', doc.title);
          if (n) { doc.title = n; A.touchDoc(doc, false); A.save(); renderDocTree(); if (A.state.activeDocId === doc.id) A.el('docTitle').value = n; }
        } }
      ];
      if (idx > 0) {
        items.push({ label: '上移', onClick: function () {
          siblings.forEach(function (d, k) { d.order = k; });
          var tmp = siblings[idx - 1].order; siblings[idx - 1].order = doc.order; doc.order = tmp;
          A.save(); renderDocTree();
        } });
      }
      if (idx >= 0 && idx < siblings.length - 1) {
        items.push({ label: '下移', onClick: function () {
          siblings.forEach(function (d, k) { d.order = k; });
          var tmp = siblings[idx + 1].order; siblings[idx + 1].order = doc.order; doc.order = tmp;
          A.save(); renderDocTree();
        } });
      }
      if (doc.type === 'chapter' && (b.volumes || []).length) {
        items.push({ label: '移至分卷…', onClick: function () {
          var vItems = [{ label: '未分卷', onClick: function () { doc.vol = ''; A.save(); renderDocTree(); } }];
          b.volumes.forEach(function (v) {
            vItems.push({ label: '📁 ' + v.title, onClick: function () { doc.vol = v.id; A.save(); renderDocTree(); } });
          });
          A.popMenu(e.clientX, e.clientY, vItems);
        } });
      }
      A.popMenu(e.clientX, e.clientY, items);
    };

    A.el('btnNewDoc').onclick = function () { newDocDialog('chapter', ''); };
    A.el('btnNewVolume').onclick = async function () {
      var b = A.activeBook(); if (!b) return;
      var name = await A.prompt('新建分卷', '分卷名', '第一卷');
      if (!name) return;
      b.volumes = b.volumes || []; b.volumes.push({ id: A.uid(), title: name });
      A.save(); renderDocTree();
    };
    A.el('btnFtToggle').onclick = function () {
      var p = A.el('fileTreePane'); p.classList.toggle('collapsed');
      this.textContent = p.classList.contains('collapsed') ? '›' : '‹';
    };
    var chatToggle = A.el('btnChatToggle');
    if (chatToggle) chatToggle.onclick = function () {
      var p = A.el('chatPane'); p.classList.toggle('show');
      this.classList.toggle('on', p.classList.contains('show'));
    };
    A.el('btnToolsInEd').onclick = function () { A.showView('toolbox'); };

    /* 顶部 AI 工具 */
    A.$$('.ai-tool[data-ai]').forEach(function (b) { b.onclick = function () { runPaperTool(b.dataset.ai); }; });
    A.el('btnFormatMenu').onclick = function (e) {
      A.popMenu(e.clientX, e.clientY, [
        { label: '清理空行与行尾空格', onClick: function () { formatText('blank'); } },
        { label: '段间统一空行 + 去段首空格', onClick: function () { formatText('para'); } },
        { label: '中文标点规范', onClick: function () { formatText('punct'); } },
        { label: '全部执行', onClick: function () { formatText('all'); } }
      ]);
    };
    var btnTypo = A.el('btnTypo');
    if (btnTypo) btnTypo.onclick = typoModal;
    var btnFocus = A.el('btnFocus');
    function setFocusMode(on) {
      document.body.classList.toggle('focus-mode', !!on);
      if (btnFocus) {
        btnFocus.classList.toggle('on', !!on);
        var sp = btnFocus.querySelector('span');
        if (sp) sp.textContent = on ? '退出专注' : '专注';
      }
    }
    if (btnFocus) btnFocus.onclick = function () { setFocusMode(!document.body.classList.contains('focus-mode')); };
    A.el('btnTimeMachine').onclick = timeMachine;
    A.el('btnEdSettings').onclick = function () { A.settingsModal('models'); };
    A.el('btnNewChat').onclick = function () {
      var b = A.activeBook(); if (!b) return;
      A.newChat(b.id, A.state.chatMode); A.save(); A.el('aiOutput').textContent = ''; renderChat();
    };
    A.el('btnChatHistory').onclick = chatHistory;

    /* 概要 */
    A.el('btnSummary').onclick = summarizeCurrent;
    A.el('btnSummaryAll').onclick = summarizeAll;

    /* 本章目标字数快速修改 */
    var goalWrap = A.el('goalWrap');
    if (goalWrap) goalWrap.onclick = async function () {
      var cur = Number(A.state.settings.chapterGoal) || 3000;
      var v = await A.prompt('设置本章目标字数', '例如 3000', String(cur));
      if (v === null) return;
      var n = Math.max(100, Math.min(100000, parseInt(v, 10) || cur));
      A.state.settings.chapterGoal = n; A.save(); updateCounts(); A.toast('本章目标字数已设为 ' + n + ' 字');
    };

    /* 划词悬浮 AI 气泡 */
    var selTb = A.el('selToolbar');
    function hideSelToolbar() { if (selTb) selTb.hidden = true; }
    if (selTb) {
      ed.addEventListener('mouseup', function (e) {
        setTimeout(function () {
          if (ed.selectionEnd - ed.selectionStart < 2) { hideSelToolbar(); return; }
          var wrap = ed.parentElement;
          if (!wrap) return;
          var rect = wrap.getBoundingClientRect();
          var x = Math.max(12, Math.min(rect.width - 310, e.clientX - rect.left - 120));
          var y = Math.max(8, e.clientY - rect.top - 48);
          selTb.style.left = x + 'px';
          selTb.style.top = y + 'px';
          selTb.hidden = false;
        }, 10);
      });
      ed.addEventListener('input', hideSelToolbar);
      ed.addEventListener('scroll', hideSelToolbar);
      document.addEventListener('mousedown', function (e) {
        if (!selTb.hidden && !selTb.contains(e.target) && e.target !== ed) hideSelToolbar();
      });
      selTb.addEventListener('mousedown', function (e) { e.preventDefault(); });
      selTb.addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-sel]');
        if (!btn) return;
        var act = btn.dataset.sel;
        var txt = ed.value.slice(ed.selectionStart, ed.selectionEnd);
        hideSelToolbar();
        if (!txt.trim()) return;
        if (act === 'copy') { A.copy(txt); return; }
        var tpl = A.template(act); if (!tpl) return;
        if (document.body.classList.contains('focus-mode')) setFocusMode(false);
        var cp = A.el('chatPane');
        if (cp && window.innerWidth <= 900 && !cp.classList.contains('show')) cp.classList.add('show');
        A.runAI({
          prompt: tpl.build({}) + '\n\n--- 选中片段 ---\n' + txt,
          refs: A.getContextRefs().concat(tempRefs),
          outputEl: A.el('aiOutput'), statusEl: A.el('outStatus'),
          sendBtn: A.el('btnSend'), stopBtn: A.el('btnStop'),
          onDone: function () { A.toast('已生成至右侧输出区，可点「替换选中」一键应用'); }
        });
      });
    }

    /* 右侧 AI 面板拖拽调宽 */
    var resizer = A.el('chatResizer'), chatPane = A.el('chatPane');
    if (resizer && chatPane) {
      resizer.addEventListener('mousedown', function (e) {
        if (window.innerWidth <= 900) return;
        e.preventDefault();
        var startX = e.clientX, startW = chatPane.getBoundingClientRect().width;
        resizer.classList.add('dragging');
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';
        function onMove(ev) {
          var w = Math.max(300, Math.min(640, Math.round(startW + (startX - ev.clientX))));
          chatPane.style.width = w + 'px';
        }
        function onUp() {
          resizer.classList.remove('dragging');
          document.body.style.cursor = '';
          document.body.style.userSelect = '';
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
          A.state.settings.chatWidth = Math.round(chatPane.getBoundingClientRect().width);
          A.save();
        }
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });
    }

    /* 正文工具条 */
    function setReadAloudLabel(on) {
      var b = A.el('btnReadAloud'); if (!b) return;
      b.classList.toggle('on', !!on);
      var sp = b.querySelector('span');
      if (sp) sp.textContent = on ? '停止朗读' : '朗读';
      else b.textContent = on ? '停止朗读' : '朗读';
    }
    A.el('btnReadAloud').onclick = function () {
      if (!window.speechSynthesis) { A.toast('当前浏览器不支持朗读', true); return; }
      if (speaking) { speechSynthesis.cancel(); speaking = false; setReadAloudLabel(false); return; }
      var u = new SpeechSynthesisUtterance((selectionOrAll() || '').slice(0, 4000));
      u.lang = 'zh-CN'; u.rate = 1;
      u.onend = function () { speaking = false; setReadAloudLabel(false); };
      speaking = true; setReadAloudLabel(true); speechSynthesis.speak(u);
    };
    A.el('btnHighlight').onclick = function () {
      highlightOn = !highlightOn;
      this.classList.toggle('on', highlightOn); renderMarks();
      if (highlightOn) A.toast('高亮模式：选中文字后点下方「＋ 标记选中文字」');
    };
    var btnFR = A.el('btnFindReplace');
    if (btnFR) btnFR.onclick = findReplaceModal;
    document.addEventListener('keydown', function (e) {
      if (A.currentView === 'editor' && (e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 'h') {
        e.preventDefault(); findReplaceModal();
      } else if (e.key === 'Escape') {
        hideSelToolbar();
        if (document.body.classList.contains('focus-mode') && !document.querySelector('.modal-mask')) {
          setFocusMode(false);
        }
      }
    });
    A.el('btnClearDoc').onclick = async function () {
      if (!await A.confirm('清空当前文档正文？会自动留一份快照，可从时光机恢复。')) return;
      var d = A.activeDoc(); if (!d) return;
      pushUndo(ed.value); A.touchDoc(d, true);
      ed.value = ''; d.content = ''; A.updateWordCache(d); A.save(); updateCounts(); renderMarks();
    };
    A.el('btnCopyDoc').onclick = function () { A.copy(ed.value); };
    A.el('btnAutoWrite').onclick = autoWriteDialog;

    /* 对话区 */
    A.el('btnModeMenu').onclick = function (e) {
      e.stopPropagation();
      var m = A.el('modeMenu'); m.hidden = !m.hidden;
    };
    A.$$('#modeMenu button').forEach(function (b) {
      b.onclick = function () {
        A.state.chatMode = b.dataset.mode; A.save();
        A.el('modeMenu').hidden = true; renderChat();
        if (b.dataset.mode !== 'chat') A.el('promptSelect').value = b.dataset.mode === 'write' ? 'prose' : 'p_ask';
      };
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.mode-wrap')) A.el('modeMenu').hidden = true;
    });
    A.el('btnAtRefs').onclick = A.refPicker;
    A.el('btnAddFile').onclick = async function () {
      var files = await A.pickFiles('.txt,.md,text/plain,text/markdown', true);
      if (!files.length) return;
      for (var i = 0; i < files.length; i++) {
        var text = await A.readText(files[i]);
        tempRefs.push({ title: files[i].name, content: text.slice(0, 30000) });
      }
      A.save(); renderCtx(); A.toast('已添加 ' + files.length + ' 个片段');
    };
    A.el('btnSend').onclick = send;
    A.el('aiInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); }
    });
    A.autoGrow(A.el('aiInput'), 220);

    /* 输出操作 */
    A.el('btnInsert').onclick = function () { insertAtCursor(A.el('aiOutput').textContent, false); };
    A.el('btnReplaceSel').onclick = function () {
      var ed2 = A.el('editor');
      if (ed2.selectionEnd <= ed2.selectionStart) { A.toast('请先选中要替换的文字', true); return; }
      insertAtCursor(A.el('aiOutput').textContent, true);
    };
    A.el('btnAppend').onclick = function () {
      var ed2 = A.el('editor'); var old = ed2.selectionStart;
      ed2.selectionStart = ed2.selectionEnd = ed2.value.length;
      insertAtCursor('\n\n' + A.el('aiOutput').textContent, false);
      ed2.selectionStart = ed2.selectionEnd = old;
    };
    A.el('btnSaveAsDoc').onclick = function () {
      var b = A.activeBook(); if (!b) { A.toast('请先打开作品', true); return; }
      var text = A.el('aiOutput').textContent; if (!text) { A.toast('输出为空', true); return; }
      var d = A.newDoc(b.id, { type: 'note', title: 'AI 输出 ' + A.fmtTime().slice(-5), content: text });
      A.save(); renderDocTree(); A.toast('已存为文档：' + d.title);
    };
    A.el('btnCopyOut').onclick = function () { A.copy(A.el('aiOutput').textContent); };
    A.el('btnClearOut').onclick = function () { A.el('aiOutput').textContent = ''; A.el('outStatus').textContent = ''; };

    /* 导入 / 导出 */
    A.el('btnImport').onclick = importIntoBook;
    A.el('btnExport').onclick = function (e) { exportMenu(e.clientX, e.clientY); };
  }

  A.bindEditor = bindEditor;
  A.renderAllEditor = renderAll;
  A.flushEditor = flush;
})(window.App);
