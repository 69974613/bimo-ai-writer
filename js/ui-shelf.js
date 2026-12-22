/* ui-shelf.js — 书架、分组、回收站、创建作品、导入 */
window.App = window.App || {};
(function (A) {
  'use strict';

  var shelfTab = 'works';

  var BOOK_TEMPLATES = [
    { name: '都市异能 · 悬疑', genre: '都市脑洞', intro: '普通人获得一项有代价的能力，被卷进一连串无法解释的事件。',
      docs: [
        { type: 'setting', title: '世界观设定', content: '【能力规则】\n【代价与限制】\n【知情者范围】\n【世界与现实的差异】\n' },
        { type: 'character', title: '主角', content: '姓名：\n年龄/职业：\n核心欲望：\n致命缺陷：\n说话方式：\n' },
        { type: 'outline', title: '三幕大纲', content: '第一幕（起因）：\n第二幕（对抗）：\n第三幕（解决）：\n核心悬念：\n' },
        { type: 'chapter', title: '第一章', content: '' }
      ] },
    { name: '东方玄幻 · 升级', genre: '东方玄幻', intro: '低微出身的少年，靠一门残缺功法一步步撞开上层世界的门。',
      docs: [
        { type: 'setting', title: '修炼体系', content: '境界划分：\n资源与稀缺性：\n宗门势力：\n主角金手指与代价：\n' },
        { type: 'character', title: '主角', content: '姓名：\n出身：\n核心欲望：\n最怕失去：\n' },
        { type: 'outline', title: '分卷大纲', content: '第一卷：\n第二卷：\n第三卷：\n' },
        { type: 'chapter', title: '第一章', content: '' }
      ] },
    { name: '悬疑推理 · 单元案', genre: '悬疑灵异', intro: '一个总在案发现场出现的普通人，与一桩跨越十年的旧案。',
      docs: [
        { type: 'setting', title: '案件设定', content: '核心诡计：\n线索与误导线索：\n知情者关系：\n真相与伏笔回收点：\n' },
        { type: 'character', title: '侦探 / 主角', content: '姓名：\n职业：\n为什么非要查下去：\n' },
        { type: 'outline', title: '线索时间线', content: '十年前：\n案发前一周：\n案发当日：\n现在：\n' },
        { type: 'chapter', title: '第一章', content: '' }
      ] },
    { name: '科幻 · 近未来', genre: '科幻末世', intro: '一项被滥用的技术，让「记忆」成了可以买卖的东西。',
      docs: [
        { type: 'setting', title: '技术与社会', content: '技术原理（一句话）：\n谁在获利：\n谁被排除在外：\n法律与灰色地带：\n' },
        { type: 'character', title: '主角', content: '姓名：\n职业：\n与技术的私人关系：\n' },
        { type: 'outline', title: '主线大纲', content: '起：\n承：\n转：\n合：\n' },
        { type: 'chapter', title: '第一章', content: '' }
      ] }
  ];

  A.onView.shelf = renderShelf;

  function visibleBooks() {
    var q = (A.el('bookSearch') ? A.el('bookSearch').value : '').trim().toLowerCase();
    var list = A.state.books.filter(function (b) {
      if (shelfTab === 'trash' ? !b.trashed : b.trashed) return false;
      if (A.state.activeGroup === 'ungrouped') { if (b.group) return false; }
      else if (A.state.activeGroup !== 'all' && b.group !== A.state.activeGroup) return false;
      if (!q) return true;
      if ((b.title + ' ' + b.intro + ' ' + b.genre).toLowerCase().indexOf(q) >= 0) return true;
      return (b.docs || []).some(function (d) { return d.title.toLowerCase().indexOf(q) >= 0; });
    });
    var sort = A.state.sort;
    list.sort(function (a, b) {
      if (sort === 'title') return a.title.localeCompare(b.title, 'zh');
      if (sort === 'created') return b.createdAt - a.createdAt;
      if (sort === 'words') return bookWords(b) - bookWords(a);
      return b.updatedAt - a.updatedAt;
    });
    return list;
  }
  function bookWords(b) {
    return A.bookWordCache(b).total;
  }

  // 日更看板：没有作品时不显示，避免空书架上出现一排 0
  function renderStats() {
    var box = A.el('shelfStats');
    if (!box || !A.writingStats) return;
    var hasBook = A.state.books.some(function (b) { return !b.trashed; });
    if (!hasBook) { box.innerHTML = ''; box.hidden = true; return; }
    var s = A.writingStats();
    var all = A.state.books.reduce(function (n, b) { return b.trashed ? n : n + A.bookWordCache(b).total; }, 0);
    box.hidden = false;
    box.innerHTML =
      '<div class="st"><span class="st-n">' + s.today + '</span><span class="st-l">今日新增</span></div>' +
      '<div class="st"><span class="st-n">' + s.streak + '</span><span class="st-l">连续天数</span></div>' +
      '<div class="st"><span class="st-n">' + all + '</span><span class="st-l">总字数</span></div>' +
      '<div class="st"><span class="st-n">' + s.days + '</span><span class="st-l">累计写作天</span></div>';
  }
  A.renderStats = renderStats;

  // 备份提醒条：只在「有作品 + 字数够 + 距上次备份久」时出现；点「稍后」24 小时内不再打扰
  function renderBackupBar() {
    var bar = A.el('backupBar'), txt = A.el('backupText');
    if (!bar || !A.backupStatus) return;
    var st = A.backupStatus();
    if (!st.due) { bar.hidden = true; return; }
    txt.textContent = st.reason === 'never'
      ? '这些作品只存在这台电脑上，还没有任何备份。清理浏览器数据或系统故障都会一并丢失。'
      : '距上次备份已 ' + st.days + ' 天（上次 ' + A.fmtDate(st.lastAt) + '）。建议导出一份 JSON 存到别的盘或网盘。';
    bar.hidden = false;
  }
  A.renderBackupBar = renderBackupBar;

  function bindBackupBar() {
    var now = A.el('btnBackupNow'), later = A.el('btnBackupLater');
    if (now) now.onclick = async function () {
      var ok = await A.exportBackup(false);
      if (!ok) return;
      A.toast('已导出（不含 API Key），请把文件放到别的盘或网盘');
      renderBackupBar();
    };
    if (later) later.onclick = function () {
      A.dismissBackup(); A.save();
      renderBackupBar();
    };
  }

  function renderShelf() {
    var works = A.state.books.filter(function (b) { return !b.trashed; }).length;
    var trash = A.state.books.filter(function (b) { return b.trashed; }).length;
    A.el('worksCount').textContent = works;
    A.el('trashCount').textContent = trash;
    renderStats();
    renderBackupBar();
    A.$$('.shelf-tabs button').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === shelfTab); });
    A.el('sortSelect').value = A.state.sort;

    var groups = [{ id: 'all', name: '全部' }, { id: 'ungrouped', name: '未分组' }].concat(A.state.groups);
    A.el('groupList').innerHTML = groups.map(function (g) {
      var n = g.id === 'all'
        ? A.state.books.filter(function (b) { return !b.trashed; }).length
        : (g.id === 'ungrouped'
          ? A.state.books.filter(function (b) { return !b.trashed && !b.group; }).length
          : A.state.books.filter(function (b) { return !b.trashed && b.group === g.id; }).length);
      return '<button data-g="' + A.esc(g.id) + '" class="' + (A.state.activeGroup === g.id ? 'active' : '') + '">' +
        A.esc(g.name) + ' ' + n + '</button>';
    }).join('');

    var books = visibleBooks();
    var cards = [];
    if (shelfTab === 'works') {
      var createCls = (books.length === 0) ? 'book-card create wide' : 'book-card create';
      cards.push('<div class="' + createCls + '" data-act="create"><div class="plus">＋</div>' +
        '<div class="c-title">创建新作品</div><div class="c-sub">开始写作</div>' +
        '<button class="import-link" data-act="import">↥ 导入现有作品</button></div>');
    }
    books.forEach(function (b, idx) {
      var hash = 0, s = String(b.id || b.title || idx);
      for (var i = 0; i < s.length; i++) hash = ((hash << 5) - hash + s.charCodeAt(i)) | 0;
      var covIdx = Math.abs(hash) % 6;
      var coverHtml = b.cover
        ? '<img src="' + A.esc(b.cover) + '" alt="">'
        : '<div class="spine-inner"><span class="spine-genre">' + A.esc(b.genre || '小说') + '</span><span class="spine-title">' + A.esc(b.title) + '</span></div>';
      cards.push('<div class="book-card" data-book="' + b.id + '">' +
        '<span class="book-tag">' + A.esc(b.genre || '小说') + '</span>' +
        '<button class="book-menu" data-menu="' + b.id + '" title="更多操作">⋮</button>' +
        '<div class="book-cover spine-cover cov-' + covIdx + '">' + coverHtml + '</div>' +
        '<div class="book-name">' + A.esc(b.title) + '</div>' +
        '<div class="book-desc">' + A.esc(b.intro || '暂无简介') + '</div>' +
        '<div class="book-date">' + A.fmtDate(b.updatedAt) + ' · ' + bookWords(b) + ' 字</div>' +
        '</div>');
    });
    A.el('bookGrid').innerHTML = cards.join('');
    A.el('shelfEmpty').hidden = books.length > 0 || shelfTab === 'works';
  }

  function bindShelf() {
    bindBackupBar();
    A.$$('.shelf-tabs button').forEach(function (b) {
      b.onclick = function () { shelfTab = b.dataset.tab; renderShelf(); };
    });
    A.el('bookSearch').oninput = renderShelf;
    A.el('sortSelect').onchange = function () { A.state.sort = this.value; A.save(); renderShelf(); };
    A.el('btnGroupPrev').onclick = function () { A.state.activeGroup = 'all'; A.save(); renderShelf(); };
    A.el('btnAddGroup').onclick = async function () {
      var name = await A.prompt('新建分组', '分组名', '');
      if (!name) return;
      var g = { id: A.uid(), name: name };
      A.state.groups.push(g); A.state.activeGroup = g.id; A.save(); renderShelf();
    };
    A.el('groupList').onclick = function (e) {
      var b = e.target.closest('[data-g]'); if (!b) return;
      if (e.button === 2) return;
      A.state.activeGroup = b.dataset.g; A.save(); renderShelf();
    };
    A.el('groupList').oncontextmenu = function (e) {
      var b = e.target.closest('[data-g]'); if (!b || b.dataset.g === 'all' || b.dataset.g === 'ungrouped') return;
      e.preventDefault();
      A.popMenu(e.clientX, e.clientY, [
        { label: '重命名', onClick: async function () {
          var g = A.state.groups.find(function (x) { return x.id === b.dataset.g; });
          var n = await A.prompt('重命名分组', '分组名', g.name);
          if (n) { g.name = n; A.save(); renderShelf(); }
        } },
        { label: '删除分组', danger: true, onClick: async function () {
          if (!await A.confirm('删除分组？组内作品会回到未分组。')) return;
          A.state.groups = A.state.groups.filter(function (x) { return x.id !== b.dataset.g; });
          A.state.books.forEach(function (bk) { if (bk.group === b.dataset.g) bk.group = ''; });
          A.state.activeGroup = 'all'; A.save(); renderShelf();
        } }
      ]);
    };
    A.el('bookGrid').onclick = function (e) {
      var menu = e.target.closest('[data-menu]');
      if (menu) { e.stopPropagation(); bookMenu(menu.dataset.menu, e.clientX, e.clientY); return; }
      var act = e.target.closest('[data-act]');
      if (act) {
        e.stopPropagation();
        if (act.dataset.act === 'create') createBookModal();
        else if (act.dataset.act === 'import') importBook();
        return;
      }
      var card = e.target.closest('[data-book]');
      if (card) A.openBook(card.dataset.book);
    };
  }

  function bookMenu(id, x, y) {
    var b = A.book(id); if (!b) return;
    var items = b.trashed ? [
      { label: '恢复作品', onClick: function () { b.trashed = false; A.save(); renderShelf(); A.toast('已恢复'); } },
      { label: '彻底删除', danger: true, onClick: async function () {
        if (!await A.confirm('彻底删除「' + b.title + '」？不可撤销。')) return;
        A.state.books = A.state.books.filter(function (x) { return x.id !== id; }); A.save(); renderShelf();
      } }
    ] : [
      { label: '打开写作', onClick: function () { A.openBook(id); } },
      { label: '编辑信息', onClick: function () { editBookInfo(id); } },
      { label: '移动到分组', onClick: function () { moveGroup(id, x, y); } },
      { label: '导出全书 TXT', onClick: function () { A.exportBookTxt(id); } },
      { label: '复制一份', onClick: function () {
        var c = JSON.parse(JSON.stringify(b)); c.id = A.uid(); c.title = b.title + '（副本）'; c.createdAt = c.updatedAt = A.now();
        var idMap = {};
        (c.volumes || []).forEach(function (v) { var nv = A.uid(); idMap[v.id] = nv; v.id = nv; });
        c.docs.forEach(function (d) {
          var nd = A.uid(); idMap[d.id] = nd; d.id = nd;
          if (d.vol && idMap[d.vol]) d.vol = idMap[d.vol];
        });
        c.refs = (c.refs || []).map(function (r) { return idMap[r] || r; }).filter(function (r) { return idMap[r]; });
        c.chats = []; c.activeChatId = '';
        A.state.books.unshift(c); A.save(); renderShelf(); A.toast('已复制');
      } },
      { label: '移入回收站', danger: true, onClick: function () { b.trashed = true; A.save(); renderShelf(); } }
    ];
    if (shelfTab === 'trash' && A.state.books.filter(function (x) { return x.trashed; }).length) {
      items.push({ label: '清空回收站', danger: true, onClick: async function () {
        if (!await A.confirm('清空回收站？所有作品将被彻底删除。')) return;
        A.state.books = A.state.books.filter(function (x) { return !x.trashed; }); A.save(); renderShelf();
      } });
    }
    A.popMenu(x, y, items);
  }

  function moveGroup(id, x, y) {
    var b = A.book(id);
    var items = [{ label: '未分组', onClick: function () { b.group = ''; A.save(); renderShelf(); } }];
    A.state.groups.forEach(function (g) {
      items.push({ label: g.name, onClick: function () { b.group = g.id; A.save(); renderShelf(); } });
    });
    A.popMenu(x, y, items);
  }

  function editBookInfo(id) {
    var b = A.book(id);
    var html =
      '<div class="field"><label>书名</label><input id="biTitle" value="' + A.esc(b.title) + '"></div>' +
      '<div class="field"><label>题材</label><input id="biGenre" value="' + A.esc(b.genre || '') + '" placeholder="小说 / 都市 / 玄幻…"></div>' +
      '<div class="field"><label>简介</label><textarea id="biIntro">' + A.esc(b.intro || '') + '</textarea></div>' +
      '<div class="field"><label>封面 URL</label><input id="biCover" value="' + A.esc(b.cover || '') + '" placeholder="可选，图片链接"></div>';
    A.modal({ title: '编辑作品信息', html: html, buttons: [
      { label: '取消', onClick: function (c) { c(); } },
      { label: '保存', primary: true, onClick: function (c) {
        b.title = A.el('biTitle').value.trim() || b.title;
        b.genre = A.el('biGenre').value.trim();
        b.intro = A.el('biIntro').value.trim();
        b.cover = A.el('biCover').value.trim();
        b.updatedAt = A.now(); A.save(); c(); renderShelf();
      } }
    ] });
  }

  /* ---------- 创建作品 ---------- */
  function createBookModal() {
    var html =
      '<h3>创建新作品</h3><div class="muted" style="margin-bottom:14px">选择一种方式，开始你的新书</div>' +
      '<div class="create-cards">' +
      '<div class="create-card feature" data-create="forge"><span class="new-feature">新功能</span>' +
      '<div class="ct">百书熔炉</div><div class="cd">选 2-5 本对标书（榜单接口或本地 .txt），设好各书占比，AI 仿其所长、熔铸一部新书</div>' +
      '<span class="go">选择对标书 →</span></div>' +
      '<div class="create-card" data-create="template"><div class="ct">从模板创建</div>' +
      '<div class="cd">从内置题材模板挑一个起点，自动带出设定、角色与大纲骨架</div><span class="go">选择模板 →</span></div>' +
      '<div class="create-card" data-create="blank"><div class="ct">创建空白作品</div>' +
      '<div class="cd">选好题材直接创建，或和 AI 聊聊一起定书名和简介</div><span class="go">开始 →</span></div>' +
      '</div>';
    var m = A.modal({ title: '', wide: true, html: html, buttons: [{ label: '取消', onClick: function (c) { c(); } }],
      onMount: function (root, close) {
        var head = A.$('.modal-head', root); if (head) head.style.display = 'none';
        A.$$('[data-create]', root).forEach(function (c) {
          c.onclick = function () {
            close();
            var t = c.dataset.create;
            if (t === 'blank') blankBookModal();
            else if (t === 'template') templateBookModal();
            else { A.showView('rank'); A.toast('选好对标书并设好比例后，点「生成熔铸方案」'); }
          };
        });
      }
    });
    return m;
  }

  function blankBookModal() {
    var html =
      '<div class="field"><label>书名</label><input id="nbTitle" placeholder="可以先空着"></div>' +
      '<div class="field"><label>题材</label><input id="nbGenre" placeholder="例如：都市异能 / 古言 / 悬疑"></div>' +
      '<div class="field"><label>简介</label><textarea id="nbIntro" placeholder="一句话就够"></textarea></div>' +
      '<div class="row"><button id="nbAi" class="tb">✦ 和 AI 聊聊，帮我把书名和简介定下来</button></div>' +
      '<div id="nbAiOut" class="tool-output" style="min-height:90px;margin-top:8px"></div>';
    A.modal({ title: '创建空白作品', html: html, buttons: [
      { label: '取消', onClick: function (c) { c(); } },
      { label: '创建', primary: true, onClick: function (c) {
        var b = A.newBook({ title: A.el('nbTitle').value.trim() || '未命名作品', genre: A.el('nbGenre').value.trim(), intro: A.el('nbIntro').value.trim() });
        A.newDoc(b.id, { type: 'chapter', title: '第一章' });
        A.newDoc(b.id, { type: 'setting', title: '世界观设定', content: '【题材】\n【核心冲突】\n【主角金手指与代价】\n' });
        A.newChat(b.id, 'chat');
        A.save(true); c(); A.openBook(b.id);
      } }
    ], onMount: function (root) {
      if (A.bindPlainCopy) A.bindPlainCopy(A.el('nbAiOut', root));
      A.el('nbAi', root).onclick = function () {
        var genre = A.el('nbGenre').value.trim() || '未指定题材';
        A.runAI({
          prompt: '为这个题材想 5 组书名与一句话简介。题材：' + genre + '。格式：每行「书名 ｜ 简介」，只输出 5 行。',
          outputEl: A.el('nbAiOut', root),
          onDone: function (txt) {
            var first = txt.split('\n').find(function (l) { return l.indexOf('｜') > 0; });
            if (first && !A.el('nbTitle').value.trim()) {
              var parts = first.split('｜');
              A.el('nbTitle').value = parts[0].replace(/^[\d\s.、\-]+/, '').trim();
              A.el('nbIntro').value = (parts[1] || '').trim();
            }
          }
        });
      };
    } });
  }

  function templateBookModal() {
    var html = '<div class="muted" style="margin-bottom:10px">模板会预置设定、角色、大纲与第一章空文档，之后都可以随便改。</div>' +
      BOOK_TEMPLATES.map(function (t, i) {
        return '<div class="list-row"><div class="grow"><b>' + A.esc(t.name) + '</b><div class="dim small">' + A.esc(t.intro) + '</div></div>' +
          '<button class="mini" data-tpl="' + i + '">使用</button></div>';
      }).join('') +
      '<div class="field" style="margin-top:12px"><label>书名</label><input id="tplTitle" placeholder="留空则用模板名"></div>';
    A.modal({ title: '从模板创建', html: html, buttons: [{ label: '取消', onClick: function (c) { c(); } }],
      onMount: function (root, close) {
        A.$$('[data-tpl]', root).forEach(function (btn) {
          btn.onclick = function () {
            var t = BOOK_TEMPLATES[Number(btn.dataset.tpl)];
            var b = A.newBook({
              title: A.el('tplTitle').value.trim() || t.name, genre: t.genre, intro: t.intro
            });
            t.docs.forEach(function (d) { A.newDoc(b.id, d); });
            A.newChat(b.id, 'chat');
            A.save(true); close(); A.openBook(b.id);
          };
        });
      } });
  }

  /* ---------- 导入现有作品 ---------- */
  async function importBook() {
    var files = await A.pickFiles('.txt,.md,text/plain,text/markdown', true);
    if (!files.length) return;
    var html = '<div class="muted" style="margin-bottom:10px">将导入 ' + files.length + ' 个文件。TXT/MD 会自动识别 UTF-8 与 GBK 编码。</div>' +
      '<div class="field"><label>导入为</label><select id="imMode"><option value="multi">每本书独立</option><option value="one">合并为一部作品</option></select></div>' +
      '<div class="field"><label>自动拆分章节</label><input id="imSplit" type="checkbox" checked> 按「第X章 / 第X回」切分</div>';
    A.modal({ title: '导入现有作品', html: html, buttons: [
      { label: '取消', onClick: function (c) { c(); } },
      { label: '开始导入', primary: true, onClick: async function (c) {
        var mode = A.el('imMode').value, split = A.el('imSplit').checked;
        c();
        var target = null;
        if (mode === 'one') {
          target = A.newBook({ title: files[0].name.replace(/\.(txt|md)$/i, '') + '（合集）' });
          A.newChat(target.id, 'chat');
        }
        for (var i = 0; i < files.length; i++) {
          var text = await A.readText(files[i]);
          var b = target || A.newBook({ title: files[i].name.replace(/\.(txt|md)$/i, '') });
          if (!target) A.newChat(b.id, 'chat');
          var parts = split ? A.splitByChapter(text) : [{ title: files[i].name.replace(/\.(txt|md)$/i, ''), content: text }];
          parts.forEach(function (p) { A.newDoc(b.id, { type: 'chapter', title: p.title, content: p.content }); });
        }
        A.save(true); renderShelf(); A.toast('已导入 ' + files.length + ' 个文件');
      } }
    ] });
  }

  /* ---------- 导出与章节切分（供其它模块复用） ---------- */
  A.splitByChapter = function (text) {
    var re = /(?:^|\n)[ \t]*((?:第[零一二三四五六七八九十百千万〇两0-9]{1,12}[章节回卷篇部集][^\n]{0,40})|(?:楔子|序章|引子|尾声|番外)[^\n]{0,30}|(?:Chapter|CHAPTER|chapter)\s+\d+[^\n]{0,40})[ \t]*(?=\n|$)/g;
    var marks = [], m;
    while ((m = re.exec(text)) !== null) marks.push({ start: m.index, title: m[1].trim(), bodyStart: re.lastIndex });
    if (marks.length < 2) return [{ title: '正文', content: text.trim() }];
    var out = [];
    if (marks[0].start > 20) out.push({ title: '序章 / 前文', content: text.slice(0, marks[0].start).trim() });
    for (var i = 0; i < marks.length; i++) {
      var end = i + 1 < marks.length ? marks[i + 1].start : text.length;
      out.push({ title: marks[i].title, content: text.slice(marks[i].bodyStart, end).trim() });
    }
    // 目录页会把「第一章 xxx / 第二章 xxx」连着列出来，每段只有一行，直接丢掉
    return out.filter(function (p) {
      return p.content && !(marks.length >= 4 && p.content.length < 30 && p.title !== '序章 / 前文');
    });
  };

  A.exportBookTxt = function (id) {
    var b = A.book(id); if (!b) return;
    var lines = [b.title, b.intro ? '\n' + b.intro : '', '\n'];
    var docs = b.docs.slice().sort(function (x, y) { return (x.order || 0) - (y.order || 0); });
    docs.filter(function (d) { return d.type === 'chapter'; }).forEach(function (d) {
      lines.push('\n\n' + d.title + '\n\n' + d.content);
    });
    A.download(b.title + '.txt', lines.join(''), 'text/plain;charset=utf-8');
    A.toast('已导出全书 TXT');
  };

  A.bindShelf = bindShelf;
  A.renderShelf = renderShelf;
})(window.App);
