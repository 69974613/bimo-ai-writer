/* tests.js — 零依赖纯函数断言；打开 tests.html 自动运行，不联网、不改数据 */
(function (A) {
  'use strict';
  var pass = 0, fail = 0, lines = [];

  function ok(name, cond, detail) {
    if (cond) { pass++; lines.push('<div class="ok">✓ ' + name + '</div>'); }
    else { fail++; lines.push('<div class="bad">✗ ' + name + (detail ? ' — ' + detail : '') + '</div>'); }
  }

  /* 端点拼接 */
  ok('endpoint 折叠尾斜杠并补路径',
    A.endpoint('https://api.example.com/v1/') === 'https://api.example.com/v1/chat/completions',
    A.endpoint('https://api.example.com/v1/'));
  ok('endpoint 不重复追加 /chat/completions',
    A.endpoint('https://x/v1/chat/completions?a=1') === 'https://x/v1/chat/completions',
    A.endpoint('https://x/v1/chat/completions?a=1'));

  /* 上下文截断 */
  var long = '开头设定ABC' + '中'.repeat(2000) + '结尾最新DEF';
  var clipped = A.llm.clipMiddle(long, 300);
  ok('clipMiddle 保头保尾', clipped.indexOf('开头设定ABC') === 0 && clipped.indexOf('结尾最新DEF') > 0 && clipped.length <= 300);
  ok('clipMiddle 短文本原样返回', A.llm.clipMiddle('短', 100) === '短');

  /* 消息预算 */
  var msgs = A.llm.buildMessages({
    system: '你是编辑', maxContextChars: 2000,
    refs: [{ title: '设定', content: 'A'.repeat(1800) + '尾部关键TAIL' }],
    prompt: '续写', history: []
  });
  var all = msgs.map(function (m) { return m.content; }).join('\n');
  ok('buildMessages 超预算时资料保尾', all.indexOf('TAIL') >= 0 && A.llm.messagesChars(msgs) <= 2400,
    '实际 ' + A.llm.messagesChars(msgs));

  /* 章节切分 */
  var parts = A.splitByChapter('第一章 开始\n正文一\n\n第二章 继续\n正文二');
  ok('splitByChapter 识别中文章节', parts.length === 2 && /第一章/.test(parts[0].title) && /第二章/.test(parts[1].title),
    parts.map(function (p) { return p.title; }).join(','));

  /* 表单渲染与收集 */
  var box = document.createElement('div');
  box.innerHTML = A.fieldsHtml([
    { key: 'a', label: 'A', type: 'input' },
    { key: 'b', label: 'B', type: 'select', options: ['x', 'y'] },
    { key: 'c', label: 'C', type: 'textarea' }
  ], { a: '<img src=x>', b: 'y', c: '正文' });
  var got = A.fieldsRead(box, [{ key: 'a' }, { key: 'b' }, { key: 'c' }]);
  ok('fieldsHtml 转义用户输入', box.innerHTML.indexOf('&lt;img') >= 0);
  ok('fieldsRead 回读表单值', got.a === '<img src=x>' && got.b === 'y' && got.c === '正文');

  /* 备份导入安全 */
  var target = { existing: 1 };
  A.mergeSafe(target, JSON.parse('{"__proto__":{"polluted":true},"existing":2}'));
  ok('mergeSafe 阻断原型污染', !({}).polluted && target.existing === 2);

  /* 字数缓存 */
  var book = { docs: [
    { id: 'd1', type: 'chapter', content: '一二三四' },
    { id: 'd2', type: 'setting', content: '设定' }
  ] };
  var cache = A.bookWordCache(book);
  ok('字数缓存首次统计', cache.chapterTotal === 4 && cache.total === 6);
  book.docs[0].content = '一二三四五';
  A.updateWordCache(book.docs[0], book);
  ok('字数缓存增量更新', cache.chapterTotal === 5 && cache.total === 7,
    cache.chapterTotal + '/' + cache.total);

  /* 模板查找 */
  var custom = { id: 't_custom', group: 'paper', name: '测试', fields: [], build: function () { return 'ok'; } };
  A.state.customTemplates = [custom];
  ok('template 能找到自定义模板', A.template('t_custom') === custom);
  ok('template 内置优先', A.template('p_continue') && A.template('p_continue').group === 'paper');

  /* Word 兼容导出 */
  var blob = A.wordHtml('标题', '第一段\n第二段');
  ok('wordHtml 返回 msword Blob', blob instanceof Blob && /msword/.test(blob.type));

  /* 版本比较 */
  ok('versionNewer 识别补丁升级', A.versionNewer('1.1.1', '1.1.0') === true);
  ok('versionNewer 同版本不算新', A.versionNewer('1.1.0', '1.1.0') === false);
  ok('versionNewer 识别次版本升级', A.versionNewer('1.2.0', '1.1.9') === true);
  ok('versionNewer 旧版本不算新', A.versionNewer('1.0.9', '1.1.0') === false);
  ok('versionNewer 容忍 v 前缀与缺段', A.versionNewer('v2', '1.9.9') === true && A.versionNewer('1', '1.0.0') === false);

  /* 备份提醒判定 */
  var savedBooks = A.state.books, savedBackup = A.state.backup;
  A.state.books = [];
  A.state.backup = { lastAt: 0, dismissedAt: 0 };
  ok('无作品时不催备份', A.backupStatus().due === false);
  A.state.books = [{ id: 'b1', trashed: false, docs: [{ id: 'd1', type: 'chapter', content: '字'.repeat(800) }] }];
  A.invalidateWordCache();
  ok('从未备份且有字数时催备份', A.backupStatus().due === true && A.backupStatus().reason === 'never');
  A.state.backup = { lastAt: Date.now() - 2 * 86400000, dismissedAt: 0 };
  ok('刚备份过不催', A.backupStatus().due === false);
  A.state.backup = { lastAt: Date.now() - 9 * 86400000, dismissedAt: 0 };
  ok('超过 7 天再催', A.backupStatus().due === true && A.backupStatus().reason === 'stale');
  A.state.backup = { lastAt: 0, dismissedAt: Date.now() };
  ok('点稍后后 24 小时内不催', A.backupStatus().due === false);
  A.state.books = savedBooks; A.state.backup = savedBackup;
  A.invalidateWordCache();

  /* 真 docx 导出：ZIP 结构与 OOXML 内容 */
  var dz = A.docxBlob('书名', [{ heading: '第一章', level: 2, text: '正文一\n正文二<>&' }]);
  var dzLen = dz.size, dzType = dz.type;
  var dzToc = A.docxBlob('书名', [
    { heading: '第一章', level: 2, text: '甲' },
    { heading: '第二章', level: 2, text: '乙' }
  ], { toc: true });
  var dzNoNum = A.docxBlob('书名', [{ text: '无页码' }], { pageNumbers: false });
  dz.arrayBuffer().then(function (buf) {
    var bytes = new Uint8Array(buf);
    var latin = '';
    for (var i = 0; i < bytes.length; i++) latin += String.fromCharCode(bytes[i]);
    var text = new TextDecoder('utf-8').decode(bytes);   // 中文是 UTF-8 多字节，必须按 UTF-8 解码才能匹配
    ok('docx 是合法 ZIP（PK 头 + EOCD）',
      bytes[0] === 0x50 && bytes[1] === 0x4B && bytes[2] === 0x03 && bytes[3] === 0x04 &&
      latin.indexOf('PK\x05\x06') > 0, 'size=' + dzLen);
    ok('docx 含 OOXML 必需部件',
      latin.indexOf('[Content_Types].xml') > 0 && latin.indexOf('word/document.xml') > 0 &&
      latin.indexOf('_rels/.rels') > 0);
    ok('docx 正文已转义且含标题层级',
      text.indexOf('正文一') > 0 && text.indexOf('&lt;&gt;&amp;') > 0 && text.indexOf('第一章') > 0);
    ok('docx MIME 正确', /officedocument\.wordprocessingml\.document/.test(dzType));
    ok('docx 含样式表与页脚页码',
      latin.indexOf('word/styles.xml') > 0 && latin.indexOf('word/footer1.xml') > 0 &&
      text.indexOf('w:pStyle w:val="Heading2"') > 0 && latin.indexOf('PAGE') > 0);
    ok('docx 含文档属性标题',
      latin.indexOf('docProps/core.xml') > 0 && text.indexOf('<dc:title>') > 0);
    return dzToc.arrayBuffer();
  }).then(function (buf2) {
    var b2 = new Uint8Array(buf2), t2 = new TextDecoder('utf-8').decode(b2);
    var latin2 = '';
    for (var i = 0; i < b2.length; i++) latin2 += String.fromCharCode(b2[i]);
    ok('开目录时插入 TOC 域',
      t2.indexOf('TOC \\o') > 0 && t2.indexOf('目录') > 0, 'toc field');
    ok('开目录时带 settings 部件',
      latin2.indexOf('word/settings.xml') > 0 && t2.indexOf('updateFields') > 0, 'settings part');
    return dzNoNum.arrayBuffer();
  }).then(function (buf3) {
    var latin3 = '';
    var b3 = new Uint8Array(buf3);
    for (var i = 0; i < b3.length; i++) latin3 += String.fromCharCode(b3[i]);
    ok('关闭页码时不带 footer 部件与关系',
      latin3.indexOf('word/footer1.xml') < 0 && latin3.indexOf('/footer"') < 0,
      latin3.indexOf('footer') >= 0 ? 'still has footer ref' : 'clean');
    /* 版本号与分卷排序导出 */
    ok('版本号已升级到 1.4.0', A.VERSION === '1.4.0', A.VERSION);
    if (A.orderedBookBlocks) {
      var tb = {
        volumes: [{ id: 'v1', title: '第一卷' }],
        docs: [
          { id: 'c2', type: 'chapter', vol: 'v1', order: 2, title: '第二章', content: '乙' },
          { id: 'c1', type: 'chapter', vol: 'v1', order: 1, title: '第一章', content: '甲' },
          { id: 'c3', type: 'chapter', vol: '', order: 0, title: '番外', content: '丙' }
        ]
      };
      var blks = A.orderedBookBlocks(tb);
      ok('分卷导出按卷与 order 排序',
        blks.length === 4 && blks[0].level === 1 && blks[0].heading === '第一卷' &&
        blks[1].heading === '第一章' && blks[2].heading === '第二章' && blks[3].heading === '番外',
        blks.map(function (x) { return x.heading; }).join(','));
    }
    finish();
  }).catch(function (e) {
    ok('docx 生成未抛错', false, String(e && e.message || e));
    finish();
  });

  function finish() {
    document.getElementById('out').innerHTML = lines.join('') +
      '<div class="sum">通过 ' + pass + ' / ' + (pass + fail) + (fail ? '，失败 ' + fail : '，全部通过') + '</div>';
    window.__bimoTests = { pass: pass, fail: fail, done: true };
  }
})(window.App);
