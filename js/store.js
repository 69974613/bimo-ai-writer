/* store.js — 本地状态、IndexedDB 持久化、通用 UI 小工具 */
window.App = window.App || {};
(function (A) {
  'use strict';

  // 内部键刻意保留 inkwell：改名后不能动，否则老作品/Key 会“消失”
  var DB_NAME = 'inkwell', STORE = 'kv', LS_KEY = 'inkwell.state.v1';
  var STORE_LITE = 'lite', STORE_DOC = 'docs', DB_VER = 2;
  var dbPromise = null, saveTimer = null, useLS = false, lsLiteMode = false;
  var docCache = {};          // docId -> 上次落盘的正文/快照指纹，避免每轮全量重写
  var idbDocIds = new Set();  // IndexedDB STORE_DOC 中已知的 docId，用于清理已删孤儿文档
  var wordCache = new WeakMap(); // book -> {counts,total,chapterTotal}，keyup 时增量更新
  var dirty = false;          // 有改动尚未落盘：慢 IDB 补读不得覆盖内存

  A.uid = function () {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  };
  // 单一版本号来源：说明页与排障都读这里，desktop/package.json 需手动保持一致
  A.VERSION = '1.4.0';
  A.el = function (id) { return document.getElementById(id); };
  A.$ = function (sel, root) { return (root || document).querySelector(sel); };
  A.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  A.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  A.chars = function (s) { return (s || '').replace(/\s/g, '').length; };
  A.words = function (s) { return (s || '').length; };
  // 文本框随内容自动撑高：贴上千字素材时不用手动拖右下角
  A.autoGrow = function (el, maxH) {
    if (!el || el._agBound) return;
    el._agBound = true;
    var cap = maxH || 520;
    var fit = function () {
      el.style.height = 'auto';
      var h = Math.min(el.scrollHeight + 2, cap);
      el.style.height = h + 'px';
    };
    el.addEventListener('input', fit);
    el._agFit = fit;
    fit();
  };
  // 外部改了 value（载入正文、载入文件、清空）后调用一次，让高度跟上
  A.autoGrowFit = function (el) { if (el && el._agFit) el._agFit(); else if (el) { el.style.height = 'auto'; } };
  A.fmtDate = function (ts) {
    var d = new Date(ts || Date.now());
    return d.getFullYear() + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0');
  };
  A.fmtTime = function (ts) {
    var d = new Date(ts || Date.now());
    return A.fmtDate(ts) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  };
  A.now = function () { return Date.now(); };

  var PRESETS = [
    { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-v4-flash', models: ['deepseek-v4-flash', 'deepseek-v4-pro', 'deepseek-flash'] },
    { id: 'openai', name: 'OpenAI / GPT', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
    { id: 'qwen', name: '通义千问（百炼）', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
    { id: 'doubao', name: '豆包（火山方舟）', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seed-2-1-pro-260915' },
    { id: 'ofm', name: '本地免费网关 Our Free Model', baseUrl: 'http://127.0.0.1:18900/v1', model: 'combo:recommended-free' },
    { id: 'zhipu', name: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
    { id: 'moonshot', name: 'Moonshot / Kimi', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
    { id: 'siliconflow', name: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-7B-Instruct' },
    { id: 'ollama', name: '本地 Ollama', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5' },
    { id: 'custom', name: '自定义 / 本地反代', baseUrl: 'http://127.0.0.1:8000/v1', model: '' }
  ];
  A.PRESETS = PRESETS;

  function defaults() {
    return {
      version: 1,
      theme: 'paper',
      activeProviderId: '',
      activeBookId: '',
      activeDocId: '',
      activeGroup: 'all',
      sort: 'updated',
      settings: {
        temperature: 0.8, maxTokens: 8000, maxTokensV2: true, maxContextChars: 24000, stream: true, indent: true,
        autoContext: false, autoContextN: 2,
        fontFamily: 'serif', fontSize: 17, lineHeight: 2.05, pageWidth: 780, chapterGoal: 3000, chatWidth: 380,
        systemPrompt: '你是一位资深中文小说编辑与代笔作者。行文自然、具体、有画面感，避免套话、排比堆砌和 AI 腔；严格按用户要求输出，除非要求解释，否则只给正文。'
      },
      providers: [],
      groups: [],
      books: [],
      rankSources: [],
      customTemplates: [],
      chatMode: 'chat',
      flowSteps: null,
      stats: { days: {}, lastTotal: null },
      backup: { lastAt: 0, dismissedAt: 0 }
    };
  }

  A.state = defaults();

  var UNSAFE_KEYS = { __proto__: 1, constructor: 1, prototype: 1 };
  function merge(target, src) {
    if (!src || typeof src !== 'object') return target;
    Object.keys(src).forEach(function (k) {
      if (UNSAFE_KEYS[k]) return;    // 恶意备份 JSON 不得改对象原型
      if (src[k] && typeof src[k] === 'object' && !Array.isArray(src[k]) && target[k] && typeof target[k] === 'object' && !Array.isArray(target[k])) {
        merge(target[k], src[k]);
      } else if (src[k] !== undefined) {
        target[k] = src[k];
      }
    });
    return target;
  }
  A.mergeSafe = merge;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('no indexedDB')); return; }
      var req;
      try { req = indexedDB.open(DB_NAME, DB_VER); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        var db = req.result;
        // 老 store 必须保留：v1 的完整 state 既是迁移来源，也是出问题时唯一的回滚底稿
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
        if (!db.objectStoreNames.contains(STORE_LITE)) db.createObjectStore(STORE_LITE);
        if (!db.objectStoreNames.contains(STORE_DOC)) db.createObjectStore(STORE_DOC);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
      req.onblocked = function () { reject(new Error('blocked')); };
    }).catch(function (e) { useLS = true; return null; });
    return dbPromise;
  }

  function idbGet(db, store, key) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(store, 'readonly');
      var r = tx.objectStore(store).get(key);
      r.onsuccess = function () { resolve(r.result || null); };
      r.onerror = function () { reject(r.error); };
    });
  }

  function idbDocs(db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE_DOC, 'readonly');
      var req = tx.objectStore(STORE_DOC).getAll();
      var out = {};
      req.onsuccess = function () {
        (req.result || []).forEach(function (row) {
          if (row && row.id) {
            idbDocIds.add(row.id);
            var rec = { content: row.content || '', history: row.history || [], updatedAt: row.updatedAt || 0 };
            out[row.id] = rec;
            docCache[row.id] = rec;
          }
        });
        resolve(out);
      };
      req.onerror = function () { reject(req.error); };
    });
  }

  // 轻量骨架：浅拷贝剔除正文与快照，不深拷贝百万字正文，主线程耗时 < 1ms
  function makeLite(state) {
    var copy = Object.assign({}, state);
    copy.books = (state.books || []).map(function (b) {
      var bc = Object.assign({}, b);
      bc.docs = (b.docs || []).map(function (d) {
        var dc = Object.assign({}, d);
        dc.content = '';
        dc.history = [];
        return dc;
      });
      return bc;
    });
    copy._lite = true;
    return copy;
  }
  function makeDoc(d) {
    return { content: d.content || '', history: d.history || [], updatedAt: d.updatedAt || 0 };
  }
  function hydrate(state, docs) {
    var out = state || {};
    delete out._lite;
    (out.books || []).forEach(function (b) {
      (b.docs || []).forEach(function (d) {
        var c = docs[d.id];
        if (c) { d.content = c.content; d.history = c.history; }
      });
    });
    return out;
  }

  function idbRead() {
    return openDB().then(function (db) {
      if (!db) return null;
      return idbGet(db, STORE_LITE, 'state').then(function (liteRaw) {
        if (liteRaw) {
          return idbDocs(db).then(function (docs) {
            var lite = parseState(liteRaw);
            return lite ? JSON.stringify(hydrate(lite, docs)) : null;
          });
        }
        // 老用户：v1 的 kv/state 是完整数据；迁到 v2 后原记录原封不动留着
        return idbGet(db, STORE, 'state').then(function (oldRaw) {
          if (!oldRaw) return null;
          var old = parseState(oldRaw);
          if (!old) return oldRaw;
          try {
            var tx = db.transaction([STORE_LITE, STORE_DOC], 'readwrite');
            tx.objectStore(STORE_LITE).put(JSON.stringify(makeLite(old)), 'state');
            (old.books || []).forEach(function (b) {
              (b.docs || []).forEach(function (d) {
                var row = Object.assign({ id: d.id }, makeDoc(d));
                tx.objectStore(STORE_DOC).put(row, d.id);
                idbDocIds.add(d.id);
                docCache[d.id] = makeDoc(d);   // 记下指纹，避免首次保存又整库重写
              });
            });
            tx.oncomplete = function () {};
            tx.onerror = function () {};
          } catch (e) { /* 迁移失败不影响本次读取，localStorage 仍有兜底 */ }
          return oldRaw;
        });
      });
    });
  }

  function timeout(fallback, ms) {
    return new Promise(function (resolve) { setTimeout(function () { resolve(fallback); }, ms); });
  }

  function parseState(s) {
    if (!s) return null;
    try { return typeof s === 'string' ? JSON.parse(s) : s; } catch (e) { return null; }
  }

  // DeepSeek 官方在 2026/07/24 弃用 deepseek-chat / deepseek-reasoner。
  // 只升级官方端点的旧名；其他反代/订阅平台可能仍用同名，不能动。
  var DS_LEGACY = { 'deepseek-chat': 1, 'deepseek-reasoner': 1 };
  function migrateModels() {
    var changed = false;
    (A.state.providers || []).forEach(function (p) {
      var u = (p.baseUrl || '').toLowerCase();
      if (u.indexOf('api.deepseek.com') < 0) return;
      if (DS_LEGACY[p.model]) { p.model = 'deepseek-v4-flash'; changed = true; }
    });
    return changed;
  }
  A.migrateModels = migrateModels;

  // 默认最大 Token 从 4096 上调到 8000（长章不被截半句）。
  // 只在用户从未改过这个值时迁移：用 maxTokensV2 标记区分「旧默认」和「用户手动设的 4096」。
  function migrateMaxTokens() {
    var s = A.state.settings || (A.state.settings = {});
    if (s.maxTokensV2) return false;
    s.maxTokensV2 = true;
    if (!s.maxTokens || Number(s.maxTokens) === 4096) { s.maxTokens = 8000; return true; }
    return false;
  }
  function migrateAll() {
    var a = migrateModels(), b = migrateMaxTokens();
    return a || b;
  }
  A.migrateAll = migrateAll;

  A.load = async function () {
    var lsRaw = null, lsLite = false;
    try {
      lsRaw = parseState(localStorage.getItem(LS_KEY));
      lsLite = localStorage.getItem(LS_KEY + '.lite') === '1';
      if (lsLite) lsLiteMode = true;
    } catch (e) { lsRaw = null; }

    // IndexedDB 在少数环境（隐私模式 / 企业策略 / 无头浏览器）会一直 pending，
    // 超时后先用 localStorage 启动；但保留读取 Promise，稍后拿到结果再补全，避免丢数据。
    // localStorage 只剩骨架时正文全在 IDB，宁可多等一会儿也不能拿空文档启动。
    var idbPromise = idbRead();
    idbPromise.catch(function () { /* 后台补读另行处理，这里只防止未处理 rejection */ });
    var idbRaw = null;
    try { idbRaw = parseState(await Promise.race([idbPromise, timeout(null, lsLite ? 8000 : 1500)])); }
    catch (e) { useLS = true; }

    var raw = (idbRaw && lsRaw)
      ? ((idbRaw.savedAt || 0) >= (lsRaw.savedAt || 0) ? idbRaw : lsRaw)
      : (idbRaw || lsRaw);
    // 骨架数据没有正文：只要 IDB 有结果就以 IDB 为准
    if (raw && raw._lite && idbRaw) raw = idbRaw;
    if (!raw) useLS = true;
    if (raw) merge(A.state, raw);

    if (!A.state.providers.length) {
      A.state.providers = PRESETS.map(function (p) {
        return { id: p.id, name: p.name, baseUrl: p.baseUrl, model: p.model, apiKey: '', enabled: false };
      });
      A.state.activeProviderId = 'deepseek';
    }
    if (!A.state.savedAt) A.state.savedAt = 0;
    if (migrateAll()) A.save(true);   // 旧模型名升级后立即落盘，避免下次又读到旧值

    // IDB 慢于 1.5s 时，等它真正返回后若更新就补写回界面；用户已经在编辑则绝不覆盖
    idbPromise.then(function (late) {
      var later = parseState(late);
      if (!later || (later.savedAt || 0) <= (A.state.savedAt || 0)) return;
      if (dirty) {
        A.toast('本地数据库有较新版本，但当前内容已修改，未自动覆盖');
        return;
      }
      merge(A.state, later);
      if (migrateAll()) A.save(true);
      if (A.fillProviderSelects) A.fillProviderSelects();
      if (A.renderShelf) A.renderShelf();
      A.toast('已从本地数据库补全较新的数据');
    }).catch(function () { /* 读不到就算了，localStorage 仍在 */ });

    return A.state;
  };

  function persist() {
    A.state.savedAt = A.now();
    var wordsNow = 0;
    try { wordsNow = A.totalWords(); } catch (e) { wordsNow = 0; }
    if (A.trackWords) { try { A.trackWords(wordsNow); } catch (e) { /* 统计失败不能影响保存 */ } }
    var liteStr = JSON.stringify(makeLite(A.state));

    // 百万字优化：超过 15 万字或已降级为 lite 模式时，不再每次同步序列化整库到 localStorage，
    // 避免主线程卡顿与反复触发 5MB 配额异常；正文与快照统一由 IndexedDB 按章分片保管。
    var lsOk = true;
    if (!lsLiteMode && wordsNow < 150000) {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(A.state));
        try { localStorage.removeItem(LS_KEY + '.lite'); } catch (e2) {}
      } catch (e) {
        lsLiteMode = true;
      }
    } else if (wordsNow >= 150000) {
      lsLiteMode = true;
    }
    if (lsLiteMode) {
      try {
        localStorage.setItem(LS_KEY, liteStr);
        localStorage.setItem(LS_KEY + '.lite', '1');
      } catch (e2) { lsOk = false; }
    }

    var write = openDB().then(function (db) {
      if (!db) return null;
      // 只写正文/快照发生变化的文档，并清理已删除的孤儿文档
      var changed = [], alive = new Set();
      (A.state.books || []).forEach(function (b) {
        (b.docs || []).forEach(function (d) {
          alive.add(d.id);
          var cur = makeDoc(d), prev = docCache[d.id];
          if (!prev || prev.content !== cur.content ||
              prev.history.length !== cur.history.length || prev.updatedAt !== cur.updatedAt) {
            changed.push(Object.assign({ id: d.id }, cur));
          }
        });
      });
      var removed = [];
      idbDocIds.forEach(function (id) { if (!alive.has(id)) removed.push(id); });
      var tx = db.transaction([STORE_LITE, STORE_DOC], 'readwrite');
      tx.objectStore(STORE_LITE).put(liteStr, 'state');
      var docStore = tx.objectStore(STORE_DOC);
      changed.forEach(function (row) {
        docStore.put(row, row.id);
        idbDocIds.add(row.id);
        docCache[row.id] = makeDoc(row);
      });
      removed.forEach(function (id) {
        docStore.delete(id);
        idbDocIds.delete(id);
        delete docCache[id];
      });
      return new Promise(function (resolve, reject) {
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
    write.catch(function () { /* race 输掉的分支也要有人接住 rejection */ });
    if (!lsOk) {
      // localStorage 写失败（配额满且骨架也写不进）时必须让用户知道
      A.toast('本地存储写入失败（可能容量已满），请到设置里导出备份', true);
    }
    return Promise.race([write, timeout(null, 2000)]).then(function () { dirty = false; });
  }

  A.save = function (immediate) {
    dirty = true;
    var s = A.el('saveState');
    if (s) s.textContent = '保存中…';
    clearTimeout(saveTimer);
    var run = function () {
      persist().then(function () {
        if (s) { s.textContent = useLS ? '本地已保存（兼容模式）' : '本地已保存'; }
      }).catch(function (e) {
        if (s) s.textContent = '保存失败';
        A.toast('保存失败：' + (e && e.message ? e.message : e), true);
      });
      if (A.onSaved) A.onSaved();
    };
    if (immediate) return run();
    saveTimer = setTimeout(run, 550);
  };

  /* ---------- 全书字数缓存：keyup 时增量更新，不再每次遍历全书 ---------- */
  A.invalidateWordCache = function (b) {
    if (b) wordCache.delete(b);
    else wordCache = new WeakMap();
  };
  A.bookWordCache = function (b) {
    if (!b) return { counts: {}, total: 0, chapterTotal: 0 };
    var hit = wordCache.get(b);
    if (hit) return hit;
    var counts = {}, total = 0, chapterTotal = 0;
    b.docs.forEach(function (d) {
      var n = A.chars(d.content);
      counts[d.id] = n; total += n;
      if (d.type === 'chapter') chapterTotal += n;
    });
    hit = { counts: counts, total: total, chapterTotal: chapterTotal };
    wordCache.set(b, hit);
    return hit;
  };
  A.updateWordCache = function (d, book) {
    if (!d) return;
    var b = book || A.activeBook();
    var hit = b && wordCache.get(b);
    if (!hit) return;
    var n = A.chars(d.content), old = hit.counts[d.id];
    if (old === undefined) hit.counts[d.id] = n;
    else if (old !== n) {
      hit.total += n - old;
      if (d.type === 'chapter') hit.chapterTotal += n - old;
      hit.counts[d.id] = n;
    }
  };

  /* ---------- 写作日更统计：只记净增长，删除不倒扣 ---------- */
  A.dayKey = function (ts) {
    var d = new Date(ts || Date.now());
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };
  function ensureStats() {
    var s = A.state.stats;
    if (!s || typeof s !== 'object') s = A.state.stats = { days: {}, lastTotal: null };
    if (!s.days || typeof s.days !== 'object') s.days = {};
    if (s.lastTotal === undefined) s.lastTotal = null;
    return s;
  }
  A.totalWords = function () {
    return (A.state.books || []).reduce(function (n, b) { return n + A.bookWordCache(b).total; }, 0);
  };
  // 每轮保存前调用：与上次基线比对，净增部分记到今天
  A.trackWords = function (total) {
    var s = ensureStats();
    if (s.lastTotal === null || s.lastTotal === undefined) { s.lastTotal = total; return; }
    var delta = total - s.lastTotal;
    s.lastTotal = total;
    if (delta <= 0) return;
    var k = A.dayKey();
    s.days[k] = (s.days[k] || 0) + delta;
    // 只留最近 180 天，避免无限增长
    var keys = Object.keys(s.days).sort();
    while (keys.length > 180) delete s.days[keys.shift()];
  };
  A.writingStats = function () {
    var s = ensureStats();
    var today = A.dayKey();
    var todayN = s.days[today] || 0;
    var streak = 0, cursor = new Date();
    if (!todayN) cursor.setDate(cursor.getDate() - 1);   // 今天还没写不算断更
    for (var i = 0; i < 180; i++) {
      var k = A.dayKey(cursor.getTime());
      if (s.days[k]) { streak++; cursor.setDate(cursor.getDate() - 1); }
      else break;
    }
    var sum = Object.keys(s.days).reduce(function (n, k) { return n + s.days[k]; }, 0);
    return { today: todayN, streak: streak, total: sum, days: Object.keys(s.days).length };
  };
  A.resetStatsBaseline = function () { ensureStats().lastTotal = null; };

  /* ---------- 备份提醒：只提示，不自动导出（导出要用户点，文件落哪只有用户知道） ---------- */
  var BACKUP_DAYS = 7;          // 距上次备份超过这么多天就提示
  var BACKUP_MIN_WORDS = 500;   // 字数太少不打扰：刚建的书没必要催备份
  function ensureBackup() {
    var b = A.state.backup;
    if (!b || typeof b !== 'object') b = A.state.backup = { lastAt: 0, dismissedAt: 0 };
    if (typeof b.lastAt !== 'number') b.lastAt = 0;
    if (typeof b.dismissedAt !== 'number') b.dismissedAt = 0;
    return b;
  }
  A.markBackupDone = function () {
    var b = ensureBackup();
    b.lastAt = A.now();
    b.dismissedAt = 0;
  };
  // 返回 { due, reason, days, lastAt }；due=false 时界面不显示
  A.backupStatus = function () {
    var b = ensureBackup();
    var out = { due: false, reason: '', days: 0, lastAt: b.lastAt };
    var works = (A.state.books || []).filter(function (x) { return !x.trashed; });
    if (!works.length) return out;
    var total = 0;
    try { total = A.totalWords(); } catch (e) { total = 0; }
    if (total < BACKUP_MIN_WORDS) return out;
    // 本次会话点过「稍后」：24 小时内不再提示
    if (b.dismissedAt && A.now() - b.dismissedAt < 86400000) return out;
    if (!b.lastAt) { out.due = true; out.reason = 'never'; return out; }
    out.days = Math.floor((A.now() - b.lastAt) / 86400000);
    if (out.days >= BACKUP_DAYS) { out.due = true; out.reason = 'stale'; }
    return out;
  };
  A.dismissBackup = function () { ensureBackup().dismissedAt = A.now(); };

  /* ---------- 通用 UI ---------- */
  var toastTimer = null;
  A.toast = function (msg, isErr) {
    var t = A.el('toast');
    if (!t) return;
    t.textContent = msg;
    t.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; }, 2600);
  };

  A.modal = function (opt) {
    var root = A.el('modalRoot');
    var mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML =
      '<div class="modal ' + (opt.wide ? 'wide' : '') + '">' +
        '<div class="modal-head"><span>' + A.esc(opt.title || '') + '</span><button class="x" title="关闭">×</button></div>' +
        '<div class="modal-body">' + (opt.html || '') + '</div>' +
        '<div class="modal-foot"></div>' +
      '</div>';
    root.appendChild(mask);
    var closed = false;
    var close = function () {
      if (closed) return;
      closed = true;
      if (mask.parentNode) mask.parentNode.removeChild(mask);
      document.removeEventListener('keydown', onKey);
      if (opt.onClose) opt.onClose();
    };
    var onKey = function (e) { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    A.$('.x', mask).onclick = close;
    mask.addEventListener('mousedown', function (e) { if (e.target === mask && opt.maskClose !== false) close(); });
    var foot = A.$('.modal-foot', mask);
    (opt.buttons || [{ label: '关闭', onClick: function (c) { c(); } }]).forEach(function (b) {
      var btn = document.createElement('button');
      btn.className = b.primary ? 'primary' : (b.danger ? 'tb danger' : 'tb');
      if (b.danger) btn.style.color = 'var(--warn)';
      btn.textContent = b.label;
      btn.onclick = function () { b.onClick ? b.onClick(close, mask) : close(); };
      foot.appendChild(btn);
    });
    if (opt.extraFoot) foot.insertAdjacentHTML('afterbegin', opt.extraFoot);
    if (opt.onMount) opt.onMount(mask, close);
    var first = A.$('input, textarea, select', mask);
    if (first && opt.autofocus !== false) setTimeout(function () { first.focus(); }, 30);
    return { close: close, root: mask };
  };

  /* 关闭方式（× / Esc / 点遮罩）与按钮都要让 Promise 落地，否则 await 会永远挂住 */
  A.confirm = function (text, onYes) {
    return new Promise(function (resolve) {
      var settled = false;
      function finish(v) {
        if (settled) return;
        settled = true;
        if (v && typeof onYes === 'function') onYes();
        resolve(v);
      }
      A.modal({
        title: '请确认',
        html: '<div style="font-size:13px;line-height:1.7">' + A.esc(text) + '</div>',
        onClose: function () { finish(false); },
        buttons: [
          { label: '取消', onClick: function (c) { finish(false); c(); } },
          { label: '确定', primary: true, onClick: function (c) { finish(true); c(); } }
        ]
      });
    });
  };

  A.prompt = function (title, label, value) {
    return new Promise(function (resolve) {
      var settled = false;
      function finish(v) { if (settled) return; settled = true; resolve(v); }
      A.modal({
        title: title,
        html: '<div class="field"><label>' + A.esc(label) + '</label><input id="_pmtInput" value="' + A.esc(value || '') + '"></div>',
        onClose: function () { finish(null); },
        buttons: [
          { label: '取消', onClick: function (c) { finish(null); c(); } },
          { label: '确定', primary: true, onClick: function (c) { var v = A.el('_pmtInput').value.trim(); finish(v || null); c(); } }
        ],
        onMount: function (root, close) {
          A.$('#_pmtInput', root).addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { var v = e.target.value.trim(); finish(v || null); close(); }
          });
        }
      });
    });
  };

  A.popMenu = function (x, y, items) {
    var old = A.$('.menu-pop'); if (old) old.remove();
    var m = document.createElement('div');
    m.className = 'menu-pop';
    m.style.left = Math.min(x, window.innerWidth - 170) + 'px';
    m.style.top = Math.min(y, window.innerHeight - items.length * 30 - 20) + 'px';
    items.forEach(function (it) {
      var b = document.createElement('button');
      b.textContent = it.label;
      if (it.danger) b.className = 'danger';
      b.onclick = function () { m.remove(); it.onClick && it.onClick(); };
      m.appendChild(b);
    });
    document.body.appendChild(m);
    var off = function (e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', off); } };
    setTimeout(function () { document.addEventListener('mousedown', off); }, 0);
  };

  A.copy = function (text) {
    if (!text) { A.toast('没有可复制的内容', true); return; }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { A.toast('已复制'); }, function () { fallbackCopy(text); });
    } else fallbackCopy(text);
  };
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); A.toast('已复制'); } catch (e) { A.toast('复制失败，请手动选中', true); }
    ta.remove();
  }
  // 输出框是 <div>，浏览器选中复制会同时写入 text/html，粘进 textarea 时换行可能被扁平化。
  // 拦截 copy 只写 text/plain，保证「手动选中→粘贴到正文」和「追加末尾」一样保留分段。
  A.bindPlainCopy = function (el) {
    if (!el || el._plainCopy) return;
    el._plainCopy = true;
    el.addEventListener('copy', function (e) {
      var s = window.getSelection ? String(window.getSelection()) : '';
      if (!s || !e.clipboardData) return;
      // 统一换行符并只写 text/plain，防止粘贴到正文框时段落塌成一坨
      e.clipboardData.setData('text/plain', s.replace(/\r\n?/g, '\n'));
      e.preventDefault();
    });
  };

  A.download = async function (filename, content, mime) {
    var safeName = String(filename || 'download').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
    // 只有纯文本 / Markdown 需要 BOM 给 Windows 记事本识别；JSON 备份带 BOM 会被外部工具判为损坏
    var needBom = !mime || /^text\/(plain|markdown)/i.test(mime);
    var blob = content instanceof Blob ? content : new Blob([(needBom ? '\ufeff' : '') + content], { type: mime || 'text/plain;charset=utf-8' });

    // 桌面版：走主进程保存框直接写盘。Electron 33 下 <a download> + blob URL 会被
    // 静默取消，留下 UUID.tmp（用户实测全书 docx 就是这个现象），必须绕开。
    if (window.bimoSave && window.bimoSave.saveFile) {
      try {
        var buf = await blob.arrayBuffer();
        var r = await window.bimoSave.saveFile(safeName, buf);
        if (r && r.canceled) return false;
        if (r && r.ok) { A.toast('已保存：' + r.path.split(/[\\/]/).pop()); return true; }
        if (r && r.error) throw new Error(r.error);
        return false;
      } catch (e) {
        A.toast('保存失败：' + String(e && e.message ? e.message : e).slice(0, 120), true);
        return false;
      }
    }

    // 网页版兜底：<a download>。revoke 延后到 5 分钟，避免下载未完成就被回收。
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = safeName;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 300000);
    return true;
  };

  A.pickFiles = function (accept, multiple) {
    return new Promise(function (resolve) {
      var inp = A.el('filePicker');
      var clone = inp.cloneNode(true);
      inp.parentNode.replaceChild(clone, inp);
      clone.id = 'filePicker';
      clone.accept = accept || '*/*';
      clone.multiple = !!multiple;
      var settled = false;
      var done = function (files) { if (settled) return; settled = true; resolve(files); };
      clone.onchange = function () { done(Array.prototype.slice.call(clone.files || [])); clone.value = ''; };
      // 用户在系统文件框点「取消」时也要让 await 落地
      var hasCancelEvent = 'oncancel' in clone;
      clone.addEventListener('cancel', function () { done([]); });
      if (!hasCancelEvent) {
        // 只有不支持 cancel 事件的旧浏览器才用焦点兜底，避免误伤「慢慢挑文件」的用户
        window.addEventListener('focus', function onFocus() {
          window.removeEventListener('focus', onFocus);
          setTimeout(function () {
            done(clone.files && clone.files.length ? Array.prototype.slice.call(clone.files) : []);
          }, 900);
        }, { once: true });
      }
      clone.click();
    });
  };

  A.readText = async function (file) {
    var buf;
    if (file.arrayBuffer) buf = await file.arrayBuffer();
    else buf = await new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(fr.error || new Error('文件读取失败')); };
      fr.readAsArrayBuffer(file);
    });
    var bytes = new Uint8Array(buf);
    // UTF-8 BOM / GBK 简易探测：优先 UTF-8，失败则用 TextDecoder('gbk')
    try {
      var txt = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return txt.replace(/^\ufeff/, '');
    } catch (e) {
      try { return new TextDecoder('gbk').decode(bytes); } catch (e2) { return new TextDecoder('utf-8').decode(bytes); }
    }
  };

  /* ---------- 数据操作 ---------- */
  A.provider = function (id) {
    return A.state.providers.find(function (p) { return p.id === (id || A.state.activeProviderId); }) || null;
  };
  A.activeProvider = function () { return A.provider(); };
  A.book = function (id) {
    return A.state.books.find(function (b) { return b.id === (id || A.state.activeBookId); }) || null;
  };
  A.activeBook = function () { return A.book(); };
  A.doc = function (id) {
    var b = A.activeBook(); if (!b) return null;
    return b.docs.find(function (d) { return d.id === (id || A.state.activeDocId); }) || null;
  };
  A.activeDoc = function () { return A.doc(); };

  A.newBook = function (opt) {
    var b = {
      id: A.uid(), title: (opt && opt.title) || '未命名作品', intro: (opt && opt.intro) || '',
      genre: (opt && opt.genre) || '', group: (opt && opt.group) || '', cover: '',
      createdAt: A.now(), updatedAt: A.now(), trashed: false,
      docs: [], volumes: [], chats: [], activeChatId: '', refs: []
    };
    A.state.books.unshift(b);
    // 新书自带的模板文字不算“今日写作”：重置基线，下一次保存只记真正写的内容
    if (A.resetStatsBaseline) A.resetStatsBaseline();
    return b;
  };

  A.newDoc = function (bookId, opt) {
    var b = A.book(bookId); if (!b) return null;
    var d = {
      id: A.uid(), type: (opt && opt.type) || 'chapter', title: (opt && opt.title) || '未命名文档',
      vol: (opt && opt.vol) || '', content: (opt && opt.content) || '', summary: (opt && opt.summary) || '',
      marks: [], history: [], updatedAt: A.now(), order: b.docs.length
    };
    b.docs.push(d); b.updatedAt = A.now();
    return d;
  };

  // 快照存的是「改动之前」的正文；传什么就存什么，别依赖调用时的 d.content
  // 上限同时受份数与总字数约束：长章不会因 25 份全文把本地存储撑爆
  A.snapshotDoc = function (d, content) {
    if (!d) return;
    d.history = d.history || [];
    var last = d.history[d.history.length - 1];
    if (!last || last.content !== content) {
      d.history.push({ ts: A.now(), content: content, title: d.title });
      var MAX_N = 25, MIN_N = 6, MAX_CHARS = 300000;
      var sum = 0, i;
      for (i = 0; i < d.history.length; i++) sum += A.chars(d.history[i].content);
      while (d.history.length > MAX_N || (d.history.length > MIN_N && sum > MAX_CHARS)) {
        var gone = d.history.shift();
        sum -= A.chars(gone.content);
      }
    }
    d.updatedAt = A.now();
  };
  A.touchDoc = function (d, pushHistory) {
    if (!d) return;
    if (pushHistory) A.snapshotDoc(d, d.content);
    d.updatedAt = A.now();
    var b = A.activeBook(); if (b) b.updatedAt = A.now();
  };

  A.newChat = function (bookId, mode) {
    var b = A.book(bookId); if (!b) return null;
    var c = { id: A.uid(), mode: mode || 'chat', title: '新对话 ' + A.fmtTime(), createdAt: A.now(), messages: [] };
    b.chats.unshift(c); b.activeChatId = c.id;
    if (b.chats.length > 40) b.chats.length = 40;
    return c;
  };
  A.activeChat = function () {
    var b = A.activeBook(); if (!b) return null;
    return b.chats.find(function (c) { return c.id === b.activeChatId; }) || A.newChat(b.id, A.state.chatMode);
  };

  // 默认不把 API Key 写进备份文件；导入脱敏备份时把本机现有 Key 按 id 补回去
  A.exportBackup = async function (includeKeys) {
    var copy = JSON.parse(JSON.stringify(A.state));
    if (!includeKeys) {
      copy.providers = (copy.providers || []).map(function (p) {
        var q = Object.assign({}, p); delete q.apiKey; return q;
      });
      copy._keysStripped = true;
    }
    var ok = await A.download('笔墨-backup-' + A.fmtDate().replace(/\//g, '') + '.json',
      JSON.stringify(copy, null, 2), 'application/json');
    // 只有真正保存成功才算备份完成；用户在保存框点取消不消提醒条
    if (ok && A.markBackupDone) { A.markBackupDone(); A.save(true); }
    return !!ok;
  };
  A.importBackup = function (json) {
    var data = JSON.parse(json);
    if (!data || !Array.isArray(data.books)) throw new Error('文件格式不正确');
    if (data._keysStripped) {
      var keys = {};
      A.state.providers.forEach(function (p) { keys[p.id] = p.apiKey; });
      (data.providers || []).forEach(function (p) { if (keys[p.id]) p.apiKey = keys[p.id]; });
      delete data._keysStripped;
    }
    A.state = merge(defaults(), data);
    // 旧备份 / 手工文件可能缺字段，统一补齐，避免后续读取时崩
    A.state.savedAt = A.state.savedAt || 0;
    A.state.rankSources = A.state.rankSources || [];
    A.state.rankWeights = A.state.rankWeights || {};
    A.state.groups = A.state.groups || [];
    A.state.customTemplates = A.state.customTemplates || [];
    A.state.books.forEach(function (b) {
      b.docs = b.docs || []; b.volumes = b.volumes || []; b.chats = b.chats || []; b.refs = b.refs || [];
      b.docs.forEach(function (d) {
        d.marks = d.marks || []; d.history = d.history || []; d.content = d.content || '';
      });
    });
    if (!A.state.providers.length) A.state.providers = PRESETS.map(function (p) {
      return { id: p.id, name: p.name, baseUrl: p.baseUrl, model: p.model, apiKey: '', enabled: false };
    });
    migrateAll();   // 旧备份里的 chat/reasoner、旧 maxTokens 同样升级
    // 整份状态被替换：指纹与字数缓存必须重置，否则新正文可能被当成“未变化”跳过落盘
    docCache = {};
    lsLiteMode = false;
    A.invalidateWordCache();
    if (A.resetStatsBaseline) A.resetStatsBaseline();
    A.save(true);
  };
})(window.App);
