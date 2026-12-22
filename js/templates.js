/* templates.js — 提示词模板库：17 个生成器、正文工具条、工作流、降 AI、百书熔炉 */
window.App = window.App || {};
(function (A) {
  'use strict';

  function f(key, label, type, extra) {
    return Object.assign({ key: key, label: label, type: type || 'textarea' }, extra || {});
  }
  var IDEA = function () { return f('idea', '题材 / 灵感', 'textarea', { placeholder: '例如：都市异能 + 悬疑，主角能听见物品的记忆', required: true }); };
  var BOOK = function () { return f('book', '补充说明', 'textarea', { placeholder: '已有设定、想避开的套路、目标读者…' }); };
  var TEXT = function () { return f('text', '正文 / 素材', 'textarea', { placeholder: '留空则自动使用当前章节正文或选中文字', fromEditor: true }); };

  function join(values, keys) {
    return keys.map(function (k) { return values[k] ? '【' + k + '】\n' + values[k] : ''; }).filter(Boolean).join('\n\n');
  }

  A.TEMPLATES = [
    /* ---------- AI 生成器（10） ---------- */
    { id: 'title', group: 'ai', name: '书名生成器', desc: '按题材给 10 个有钩子的书名，附一句话卖点',
      fields: [IDEA(), f('count', '数量', 'select', { options: ['5', '10', '20'], default: '10' })],
      build: function (v) { return '为下面这部小说起 ' + (v.count || 10) + ' 个书名。要求：短、好记、有钩子，覆盖不同风格，不要烂大街的「之」「系统」套路。每个书名后面用一句话点出卖点。\n\n' + join(v, ['idea', 'book']); } },
    { id: 'intro', group: 'ai', name: '简介生成器', desc: '生成 3 版简介：书架版、推荐版、短视频口播版',
      fields: [IDEA(), BOOK()],
      build: function (v) { return '给下面这部小说写 3 版简介：① 书架版（120 字内，冲突前置）；② 编辑推荐版（200 字内）；③ 短视频口播版（80 字内，第一句抓人）。不要剧透结局，不要写「本书讲述了」。\n\n' + join(v, ['idea', 'book']); } },
    { id: 'goldfinger', group: 'ai', name: '金手指生成器', desc: '设计能力、代价、限制与升级路径',
      fields: [IDEA(), BOOK()],
      build: function (v) { return '为这部小说设计 3 个金手指方案，每个都要写清：能力表现、触发条件、代价与限制、成长阶段（前期/中期/后期）、以及它如何制造冲突而不是消除冲突。拒绝无代价的万能系统。\n\n' + join(v, ['idea', 'book']); } },
    { id: 'outline', group: 'ai', name: '大纲生成器', desc: '三幕式主线 + 分卷 + 关键转折点',
      fields: [IDEA(), BOOK(), f('volumes', '分卷数', 'select', { options: ['2', '3', '4', '5'], default: '3' })],
      build: function (v) { return '写一份长篇大纲：一句话核心卖点、主线三幕、' + (v.volumes || 3) + ' 个分卷（每卷：目标 / 主要冲突 / 高潮 / 卷末钩子）、5 个关键转折点、以及贯穿全书的核心悬念。用分层列表，不要空话。\n\n' + join(v, ['idea', 'book']); } },
    { id: 'detailed', group: 'ai', name: '细纲生成器', desc: '把大纲拆成逐章细纲，含场景目标与钩子',
      fields: [TEXT(), f('chapters', '章节数', 'select', { options: ['3', '5', '10'], default: '5' })],
      build: function (v) { return '把下面的大纲 / 设定细化为 ' + (v.chapters || 5) + ' 章细纲。每章写：章节标题、场景目标、出场人物、冲突与推进、信息增量、章末钩子。章与章之间要有因果，不要流水账。\n\n' + (v.text || ''); } },
    { id: 'opening', group: 'ai', name: '黄金开篇', desc: '前三章开篇，第一段即冲突',
      fields: [IDEA(), BOOK(), f('words', '目标字数', 'select', { options: ['800', '1500', '2500', '3000'], default: '1500' })],
      build: function (v) { return '写开篇第一章正文，约 ' + (v.words || 1500) + ' 字。要求：第一句就出现异常或冲突，300 字内交代主角处境，结尾留强钩子；多用具体动作与感官细节，少用形容词和内心独白；不写「命运的齿轮开始转动」这类套话。\n\n' + join(v, ['idea', 'book']); } },
    { id: 'character', group: 'ai', name: '角色生成器', desc: '人物小传：动机、缺陷、关系、声音',
      fields: [f('role', '角色定位', 'input', { placeholder: '例如：主角 / 反派 / 亦敌亦友的女配' }), IDEA(), BOOK()],
      build: function (v) { return '设计一位' + (v.role || '主要角色') + '。输出：姓名与外号、外貌两个可辨识细节、核心欲望、最深恐惧、致命缺陷、说话方式（附 2 句示例台词）、与主角的关系张力、以及一条会翻转读者预期的信息。不要写成属性表。\n\n' + join(v, ['idea', 'book']); } },
    { id: 'brainstorm', group: 'ai', name: '脑洞生成器', desc: '高概念点子 + 反向套路变体',
      fields: [IDEA(), f('count', '数量', 'select', { options: ['3', '5', '8'], default: '5' })],
      build: function (v) { return '围绕下面的方向给 ' + (v.count || 5) + ' 个高概念脑洞，每个写：一句话设定、最反直觉的一点、能撑起长篇的冲突来源、以及一个可被读者一眼记住的画面。至少 2 个要反套路。\n\n' + join(v, ['idea', 'book']); } },
    { id: 'prose', group: 'ai', name: '正文生成器', desc: '按细纲写成章正文',
      fields: [TEXT(), f('words', '目标字数', 'select', { options: ['800', '1500', '2500', '3000'], default: '1500' }), f('pov', '叙事视角', 'select', { options: ['第三人称限知', '第一人称', '第三人称全知'] })],
      build: function (v) { return '按下面的细纲写正文，约 ' + (v.words || 1500) + ' 字，' + (v.pov || '第三人称限知') + '。要求：场景化推进，对话推动冲突，动作与反应交替，避免总结性旁白；保持人物称谓一致；不要写章节总结。\n\n' + (v.text || ''); } },
    { id: 'assistant', group: 'ai', name: '通用写作助手', desc: '任何写作问题，直接问',
      fields: [f('question', '你的问题', 'textarea', { placeholder: '例如：这段节奏太慢，怎么改？', required: true }), BOOK()],
      build: function (v) { return v.question + '\n\n' + (v.book || ''); } },

    /* ---------- 实用工具箱（7） ---------- */
    { id: 'split', group: 'util', name: '拆书', desc: '把长篇拆成关键情节、人物弧线与结构',
      fields: [TEXT()],
      build: function (v) { return '拆书分析。输出四块：① 主线情节链（按起承转合列关键节点）；② 主要人物弧线（起点状态 / 转折 / 终点）；③ 结构手法（节奏、伏笔、钩子位置）；④ 可复用与应避免的写法各 3 条。基于原文，不要泛泛而谈。\n\n原文：\n' + (v.text || ''); } },
    { id: 'names', group: 'util', name: '名字生成器', desc: '按风格批量生成人名、地名、势力名',
      fields: [f('style', '风格', 'select', { options: ['现代都市', '东方古风', '西幻', '科幻', '悬疑刑侦'], default: '东方古风' }), f('kind', '类型', 'select', { options: ['人名', '地名', '势力 / 组织名', '全部'] }), f('count', '数量', 'select', { options: ['10', '20', '30'], default: '20' })],
      build: function (v) { return '生成 ' + (v.count || 20) + ' 个' + (v.style || '东方古风') + '风格的' + (v.kind || '人名') + '。要求：不生僻、不撞热门作品、同批名字风格统一但不雷同；每个后面附 6 字以内的气质提示。只输出列表。'; } },
    { id: 'cover', group: 'util', name: '封面生成器', desc: '产出可直接丢给绘图模型的封面提示词',
      fields: [IDEA(), f('style', '画风', 'select', { options: ['厚涂插画', '国风水墨', '日系轻小说', '写实电影海报', '扁平矢量'], default: '厚涂插画' })],
      build: function (v) { return '为下面这部小说写一段封面绘图提示词（中文 + 英文关键词），' + (v.style || '厚涂插画') + '风格。必须包含：主体人物与姿态、场景与光线、色调、构图留白位置（书名放哪）、负面提示词。提示词要能直接粘贴进绘图模型，不要解释。\n\n' + join(v, ['idea', 'book']); } },
    { id: 'poster', group: 'util', name: '海报生成器', desc: '宣传海报文案与视觉提示词',
      fields: [TEXT(), f('scene', '用途', 'select', { options: ['开书宣传', '上架推荐', '角色出场', '完本纪念'] })],
      build: function (v) { return '基于下面的作品内容，为「' + (v.scene || '开书宣传') + '」做一张海报：① 主标题与副标题各 3 组；② 一句 20 字内的抓人文案；③ 绘图提示词（主体、氛围、配色、留白）。\n\n作品内容：\n' + (v.text || ''); } },
    { id: 'merge', group: 'util', name: '章节合并', desc: '本机合并多个章节为一个 TXT，不消耗 Token', local: true,
      fields: [],
      runLocal: function (v, ctx) { return A.localMergeChapters(ctx); } },
    { id: 'splitfile', group: 'util', name: '章节拆分', desc: '按「第X章」自动切分文本，可批量建文档', local: true,
      fields: [TEXT(), f('perPack', '每包章数', 'select', { options: ['1', '5', '10', '20'], default: '1' })],
      runLocal: function (v, ctx) { return A.localSplitChapters(v.text, v.perPack); } },
    { id: 'range', group: 'util', name: '章节区间导出', desc: '按首尾章序号导出 TXT', local: true,
      fields: [f('from', '起始章序', 'input', { placeholder: '例如 1', default: '1' }), f('to', '结束章序', 'input', { placeholder: '留空表示到最后一章' })],
      runLocal: function (v, ctx) { return A.localRangeExport(v.from, v.to); } },

    /* ---------- 编辑器正文工具 / 对话提示词 ---------- */
    { id: 'p_continue', group: 'paper', name: '续写', desc: '接着正文往下写',
      fields: [f('words', '字数', 'select', { options: ['500', '1000', '2000', '3000'], default: '1000' }), f('hint', '走向要求', 'textarea', { placeholder: '可选：接下来要发生什么' })],
      build: function (v) { return '接着下面的正文续写约 ' + (v.words || 1000) + ' 字。保持人称、时态、称谓、文风一致，承接最后一句的情境，不要复述前文，不要写总结。' + (v.hint ? '\n走向要求：' + v.hint : ''); } },
    { id: 'p_rewrite', group: 'paper', name: '改写选中', desc: '改写选中段落',
      fields: [f('hint', '改写方向', 'textarea', { placeholder: '例如：更克制、对话更多、节奏更快' })],
      build: function (v) { return '改写选中的文字。' + (v.hint ? '方向：' + v.hint : '方向：更具体、更有画面感，去掉空泛形容与排比') + '。保持原意与信息量，只输出改写后的正文。'; } },
    { id: 'p_expand', group: 'paper', name: '扩写', desc: '把梗概铺成场景',
      fields: [f('words', '目标字数', 'select', { options: ['500', '1000', '2000'], default: '1000' })],
      build: function (v) { return '把选中内容扩写成约 ' + (v.words || 1000) + ' 字的完整场景：补环境、动作、对话、感官细节与人物反应，不新增关键情节，不改变结局。只输出正文。'; } },
    { id: 'p_polish', group: 'paper', name: '润色', desc: '不动情节，只修句子',
      fields: [], build: function () { return '润色选中文字：删冗余、换掉重复词、调整长短句节奏、修正病句。不改情节、不改人称、不新增内容。只输出润色后的正文。'; } },
    { id: 'p_review', group: 'paper', name: 'AI 审稿', desc: '按网文标准逐条挑问题',
      fields: [], build: function () { return '以资深网文编辑身份审稿，输出：① 最影响追读的 3 个问题（各引用原文片段 + 说明为什么 + 具体改法）；② 人物称谓 / 时间线 / 逻辑硬伤清单；③ 节奏曲线评价（哪段该删、哪段该扩）；④ 一句总体判断。要具体，禁止「建议加强描写」这类空话。'; } },
    { id: 'p_deslop', group: 'paper', name: 'AI 消痕 / 去 AI 味', desc: '去掉机器腔，重写为自然中文',
      fields: [], build: function () { return '重写下面的文字，去掉 AI 腔。具体做法：删掉「仿佛」「似乎」「不禁」「缓缓地」「空气中弥漫着」等高频填充词；拆散三段式排比；把概括改成具体动作或细节；让句子长短不齐；保留原意、信息、人称与情节顺序。只输出重写后的正文，不要解释。'; } },
    { id: 'p_check', group: 'paper', name: 'AI 检查', desc: '错别字、称谓、时间线、敏感冗余',
      fields: [], build: function () { return '校对下面的正文，只列问题，每条格式：原文片段 → 问题类型 → 建议改法。检查项：错别字与标点、人物称谓不一致、时间线与前后矛盾、重复用词、明显冗余句。没有问题就写「未发现明显问题」。不要改写全文。'; } },
    { id: 'p_summary', group: 'paper', name: '章节概要', desc: '生成 80 字内本章概要',
      fields: [], build: function () { return '用 80 字以内概括这一章：谁、在什么处境下做了什么、结果如何、留下什么钩子。不要评价文笔，不要写「本章讲述了」。'; } },
    { id: 'p_ask', group: 'paper', name: '自由提问', desc: '对话模式默认',
      fields: [], build: function (v, ctx) { return (ctx || {}).question || ''; } }
  ];

  /* ---------- 工作流 ---------- */
  A.FLOW_STEPS = [
    { id: 'idea', name: '脑洞扩展', desc: '把一句话灵感变成高概念设定',
      prompt: function (idea) { return '把下面这句话扩成一个能支撑长篇的高概念设定：核心设定（3 句内）、最反直觉的一点、主角的核心欲望与代价、3 个可持续制造冲突的来源。不要写大纲，不要空话。\n\n灵感：' + idea; } },
    { id: 'outline', name: '全书大纲', desc: '三幕 + 分卷 + 转折点',
      prompt: function (idea, prev) { return '基于下面的设定写全书大纲：一句话卖点、三幕主线、3 个分卷（目标/冲突/高潮/卷末钩子）、5 个关键转折、贯穿全书的核心悬念。\n\n设定：\n' + prev; } },
    { id: 'detailed', name: '前三章细纲', desc: '逐章场景目标与钩子',
      prompt: function (idea, prev) { return '把下面的大纲细化为前三章细纲。每章：标题、场景目标、出场人物、冲突推进、信息增量、章末钩子。\n\n大纲：\n' + prev; } },
    { id: 'opening', name: '黄金开篇', desc: '写第一章正文约 1500 字',
      prompt: function (idea, prev) { return '按下面的细纲写第一章正文，约 1500 字，第三人称限知。第一句就出现异常或冲突，结尾留强钩子；场景化推进，少用形容词与总结性旁白。只输出正文。\n\n细纲：\n' + prev; } },
    { id: 'chapter2', name: '第二章正文', desc: '承接第一章继续写',
      prompt: function (idea, prev) { return '承接下面的第一章，写第二章正文约 1500 字。承接结尾钩子，推进一条新信息，保持称谓与文风一致。只输出正文。\n\n第一章：\n' + prev; } }
  ];

  /* ---------- 降 AI 率 ---------- */
  A.humanizePrompt = function (type, depth, text) {
    var depthMap = {
      '极低': '只做最小改动：删掉最扎眼的套话与重复词，其余句子尽量保留。',
      '低': '替换高频模板词、调整部分句式，保留原有段落结构与大部分句子。',
      '中': '较大幅度重组句子与段落顺序（不改变事件顺序），改写大部分表述，加入具体细节。',
      '高': '彻底重写：换叙述角度的切入点、打散段落节奏、口语化，但人物、事件、信息一点不丢。'
    };
    return '把下面的' + type + '文本改写成自然的人写中文，目标：降低 AI 检测特征，同时不损失情节与信息。\n' +
      '改写深度：' + depth + '。' + (depthMap[depth] || depthMap['低']) + '\n' +
      '通用规则：删「仿佛 / 似乎 / 不禁 / 缓缓 / 弥漫 / 一丝 / 莫名 / 交织 / 映照」等模板词；拆散三段式排比；把概括句换成具体动作、感官或对话；长短句交错，允许不完整句；不要每段都收在总结句上。\n' +
      '禁止：改变人名、事件顺序、因果关系；禁止新增情节；禁止输出解释、标题或前后缀。只输出改写后的正文。\n\n正文：\n' + text;
  };

  A.forgePrompt = function (sources, weights, idea) {
    var parts = sources.map(function (s, i) {
      var excerpt = (s.excerpt || s.intro || '').slice(0, 3000);
      return '【对标书 ' + (i + 1) + '｜' + (s.title || '未命名') + '｜借鉴权重 ' + (weights[i] || 0) + '%】\n' +
        '作者/分类：' + (s.author || '—') + ' / ' + (s.tag || '—') + '\n' +
        '简介：' + (s.intro || '—') + '\n' +
        '开头节选（仅用于分析文风与节奏，禁止照搬）：\n' + (excerpt || '（无正文）');
    }).join('\n\n');
    return '你是资深网文策划。下面是 2-5 本对标书及其借鉴权重，请按权重「熔铸」出一部新书的方案，而不是拼贴。\n' +
      '输出六块：① 一句话高概念；② 从每本书各取什么所长（按权重排序，写清舍弃什么）；③ 新书核心冲突与金手指（含代价与限制）；④ 主角与 2 个关键角色小传；⑤ 三幕主线与前三章细纲；⑥ 300 字开篇试写（必须原创，不得复刻任何对标书的句子）。\n' +
      (idea ? '新书方向：' + idea + '\n' : '') + '\n' + parts;
  };

  // 内置优先，其次用户自定义：对话区与工具箱共用同一套解析规则
  A.template = function (id) {
    if (!id) return null;
    var built = A.TEMPLATES.find(function (t) { return t.id === id; });
    if (built) return built;
    return ((A.state && A.state.customTemplates) || []).find(function (t) { return t.id === id; }) || null;
  };
  A.templatesByGroup = function (g) {
    var built = A.TEMPLATES.filter(function (t) { return t.group === g; });
    return built.concat((A.state.customTemplates || []).filter(function (t) { return t.group === g; }));
  };

  /* ---------- 共用的字段渲染 / 收集（编辑器弹窗与工具箱表单同一份实现） ---------- */
  A.fieldsHtml = function (fields, values, ctxText) {
    values = values || {};
    return (fields || []).map(function (f) {
      var val = values[f.key] != null ? values[f.key] : (f.fromEditor ? (ctxText || '') : (f.default || ''));
      var body;
      if (f.type === 'select') {
        body = '<select data-k="' + A.esc(f.key) + '">' + (f.options || []).map(function (o) {
          return '<option' + (String(o) === String(val) ? ' selected' : '') + '>' + A.esc(o) + '</option>';
        }).join('') + '</select>';
      } else if (f.type === 'input') {
        body = '<input data-k="' + A.esc(f.key) + '" value="' + A.esc(val) + '" placeholder="' + A.esc(f.placeholder || '') + '">';
      } else {
        body = '<textarea data-k="' + A.esc(f.key) + '" placeholder="' + A.esc(f.placeholder || '') + '">' + A.esc(val) + '</textarea>';
      }
      return '<div class="field"><label>' + A.esc(f.label) + '</label>' + body + '</div>';
    }).join('');
  };
  A.fieldsRead = function (root, fields) {
    var v = {};
    A.$$('[data-k]', root).forEach(function (i) { v[i.dataset.k] = i.value; });
    return v;
  };

  /* ---------- 共用的 Word 兼容导出 ---------- */
  A.paras = function (text) {
    return String(text).split(/\n+/).map(function (p) {
      return '<p style="text-indent:2em;line-height:1.8">' + A.esc(p) + '</p>';
    }).join('');
  };
  A.wordHtml = function (title, bodyHtml) {
    if (typeof bodyHtml === 'string' && bodyHtml.indexOf('<') < 0) bodyHtml = A.paras(bodyHtml);
    return new Blob(['<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>' +
      A.esc(title) + '</title></head><body style="font-family:SimSun;font-size:12pt">' + bodyHtml + '</body></html>'],
      { type: 'application/msword;charset=utf-8' });
  };
})(window.App);
