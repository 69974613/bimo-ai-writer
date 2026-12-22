/* llm.js — 唯一模型调用层：任何 OpenAI 兼容 endpoints 都能接 */
window.App = window.App || {};
(function (A) {
  'use strict';

  // 同时进行的请求各自持有 controller，停止时才不会互相打断 / 漏停
  var inFlight = new Set();

  function endpoint(baseUrl) {
    var u = String(baseUrl || '').trim();
    if (!u) return '';
    u = u.split(/[?#]/)[0]                       // 去掉 query / hash
         .replace(/([^:]\/)\/+/g, '$1')          // 折叠重复斜杠，但不动协议里的 //
         .replace(/\/+$/, '');
    if (/\/chat\/completions$/.test(u)) return u;
    return u + '/chat/completions';
  }
  A.endpoint = endpoint;

  function headers(p, stream) {
    var h = { 'Content-Type': 'application/json' };
    if (p.apiKey) h['Authorization'] = 'Bearer ' + p.apiKey;
    if (stream) h['Accept'] = 'text/event-stream';
    if (p.headers) {
      try {
        var extra = typeof p.headers === 'string' ? JSON.parse(p.headers) : p.headers;
        Object.keys(extra || {}).forEach(function (k) { h[k] = extra[k]; });
      } catch (e) { /* 忽略格式错误 */ }
    }
    return h;
  }

  function isLocal(url) { return /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(String(url || '')); }
  function isGateway(url) { return /^https?:\/\/(127\.0\.0\.1|localhost):18900(\/|$)/i.test(String(url || '')); }

  // DeepSeek v4 系列默认开思考，思考走 reasoning_content，既吃 max_tokens 又会把思维链混进正文。
  // 官方支持 thinking:{type:'disabled'} 关闭；只对官方端点+已知 v4 模型自动加，反代/其他模型不动。
  // p.noThink: 'auto'(默认) | 'off'（用户强制保留思考）| 'on'（强制关闭）
  function wantsNoThink(p, model) {
    var mode = p.noThink || 'auto';
    if (mode === 'off') return false;
    if (mode === 'on') return true;
    var u = (p.baseUrl || '').toLowerCase();
    if (u.indexOf('api.deepseek.com') < 0) return false;
    return /^deepseek-(v4|flash)/i.test(String(model || p.model || ''));
  }
  A.wantsNoThink = wantsNoThink;

  function friendlyError(status, body, p) {
    var msg = '';
    try { var j = JSON.parse(body); msg = (j.error && (j.error.message || j.error)) || j.message || ''; } catch (e) { msg = (body || '').slice(0, 300); }
    if (typeof msg !== 'string') msg = JSON.stringify(msg);
    var tips = {
      400: '请求格式被拒绝，检查模型名与参数（有些服务不认 max_tokens，可在设置里改用 max_completion_tokens）。',
      401: isGateway(p.baseUrl)
        ? '网关 Key 不对：打开 %USERPROFILE%\\.our-free-model\\settings.json 复制 forwardKey（形如 ofm-...）填进 API Key。'
        : 'API Key 无效或已过期。',
      402: '账户余额不足或需要充值。',
      403: '没有权限访问该模型。',
      404: '接口路径或模型名不对：当前请求 ' + endpoint(p.baseUrl) + '（模型名：' + (p.model || '未填') + '）',
      429: '触发限流或配额不足，稍后再试。',
      500: '服务商内部错误，可重试或换模型。',
      502: '上游网关错误，稍后重试。',
      503: '服务暂不可用。'
    };
    return 'HTTP ' + status + ' · ' + (tips[status] || '') + (msg ? '\n' + msg.slice(0, 260) : '');
  }

  // 网络层失败要分场景说人话：网关没起 / 本地服务没起 / 远端跨域被拦，三种修法完全不同
  function networkHint(e, p) {
    var s = String(e && (e.message || e));
    if (!/Failed to fetch|NetworkError|Load failed|CORS|TypeError/i.test(s)) return s;
    var url = endpoint(p.baseUrl);
    if (isGateway(p.baseUrl)) {
      return '本地免费网关没有在运行（127.0.0.1:18900）。\n解决：先手动运行本地网关的 start-gateway.bat，启动后点顶部横幅的「重新检测」。';
    }
    if (isLocal(p.baseUrl)) {
      return '连不上本机服务 ' + url + '。\n解决：确认该服务已启动、端口与 Base URL 一致（Ollama 还需设置 OLLAMA_ORIGINS=*）。';
    }
    return '浏览器无法连到 ' + url + '。常见原因：① 该服务不允许网页直连（CORS）；② http/https 混用。\n解决：把本地反代 / one-api 地址填进「自定义 Base URL」，或改用支持跨域的官方端点。';
  }

  // 超长文本保头保尾：开头通常是指令/章节起始，结尾是续写最需要的上下文
  // 省略说明本身也占预算，预留后再兜底裁剪，保证返回值不超过 limit
  function clipMiddle(s, limit) {
    if (s.length <= limit) return s;
    if (limit < 120) return '…（内容因上下文预算被省略）';
    var head = Math.max(0, Math.floor(limit * 0.6) - 40);
    var tail = Math.max(0, limit - head - 80);
    var omitted = Math.max(0, s.length - head - tail);
    var out = s.slice(0, head) +
      '\n\n…（中间省略约 ' + omitted + ' 字：超出上下文预算，已保留开头与结尾）…\n\n' +
      (tail ? s.slice(s.length - tail) : '');
    return out.length > limit ? out.slice(0, limit) : out;
  }
  var msgLen = function (m) { return m ? String(m.content || '').length : 0; };

  // 限流 / 临时故障判定：只对这类错误做退避重试，400/401/404 等配置错误不重试
  function isRetryable(e) {
    var st = e && e.status;
    if (st === 429 || (st >= 500 && st <= 599)) return true;
    var s = String((e && (e.body || e.message)) || '');
    return /RATE_LIMIT|rate.?limit|too many requests|cooldown|冷却|quota|exhausted/i.test(s);
  }
  function sleepRetry(ms, signal) {
    return new Promise(function (resolve, reject) {
      if (signal && signal.aborted) return reject(new Error('aborted'));
      var t = setTimeout(resolve, ms);
      if (signal) signal.addEventListener('abort', function () { clearTimeout(t); reject(new Error('aborted')); }, { once: true });
    });
  }

  A.llm = {
    /* 组装消息：system + 引用资料 + 历史 + 本轮指令，并做统一上下文预算 */
    buildMessages: function (opt) {
      var st = A.state.settings;
      var budget = Math.max(2000, Number(opt.maxContextChars || st.maxContextChars || 24000));
      var sys = opt.system || st.systemPrompt || '';
      var msgs = sys ? [{ role: 'system', content: sys }] : [];

      // 引用资料先各占一份，最多吃掉 40% 预算
      var refBudget = Math.floor(budget * 0.4);
      var blocks = [], used = 0;
      (opt.refs || []).filter(function (r) { return r && r.content; }).forEach(function (r) {
        var text = String(r.content), left = refBudget - used;
        if (left <= 60) return;
        // 保头保尾：超长资料直接 slice(0,left) 会丢掉结尾，而结尾往往是最近章节
        var piece = clipMiddle(text, left);
        used += piece.length;
        blocks.push('--- 资料：' + (r.title || '未命名') + ' ---\n' + piece +
          (piece.length < text.length ? '\n…（该资料已按上下文预算截断）' : ''));
      });
      var refBlock = blocks.length
        ? '以下是用户关联的设定与资料，写作时必须遵守其中的专有名词、人物关系与既有事实：\n\n' + blocks.join('\n\n')
        : '';

      // 本轮指令 + 正文素材（调用方可能已把正文拼进 prompt，也可能走 opt.text）
      var prompt = opt.prompt || '';
      if (opt.text) prompt += (prompt ? '\n\n' : '') + '--- 待处理正文 ---\n' + opt.text;
      var userMsg = prompt;

      var history = (opt.history || []).filter(function (m) {
        return m && m.content && (m.role === 'user' || m.role === 'assistant');
      }).map(function (m) { return { role: m.role, content: String(m.content) }; });

      // 系统人设算固定成本；超预算时按「历史 → 资料 → 本轮」的优先级依次让位
      var avail = Math.max(1000, budget - msgLen(msgs[0]));
      var histLen = function () { return history.reduce(function (n, m) { return n + m.content.length; }, 0); };
      var total = function () { return refBlock.length + userMsg.length + histLen(); };

      while (total() > avail && history.length) history.shift();
      if (total() > avail && refBlock.length) {
        var keep = Math.max(0, avail - userMsg.length - histLen());
        // 同样保头保尾：多份资料拼接后超预算时，不能把最后一份（通常最新）直接砍掉
        refBlock = keep > 120 ? clipMiddle(refBlock, keep) : '';
      }
      // 预算实在太紧时，丢掉历史与资料，把空间全给本轮
      if (avail - refBlock.length - histLen() < 200) { history = []; refBlock = ''; }
      if (total() > avail && userMsg.length) {
        userMsg = clipMiddle(userMsg, Math.max(0, avail - refBlock.length - histLen()));
      }

      if (refBlock) msgs.push({ role: 'system', content: refBlock });
      history.forEach(function (m) { msgs.push(m); });
      if (userMsg) msgs.push({ role: 'user', content: userMsg });
      return msgs;
    },

    /* 便于 UI / 调试显示实际送出去的上下文量 */
    messagesChars: function (messages) {
      return (messages || []).reduce(function (n, m) { return n + msgLen(m); }, 0);
    },

    chat: async function (opt) {
      var p = opt.provider || A.activeProvider();
      if (!p) throw new Error('还没有配置模型，请先在设置里填 Base URL / Key / 模型名');
      var url = endpoint(p.baseUrl);
      if (!url) throw new Error('Base URL 为空');
      if (!p.model) throw new Error('模型名为空，请在设置里填写（例如 deepseek-chat / gpt-4o-mini / qwen-plus）');

      var controller = new AbortController();
      inFlight.add(controller);
      // 每个请求都有独立 controller；无论成功、失败还是被中止，都从这里注销
      try {
        // 外部传入的 signal 也桥到本次 controller
        if (opt.signal) {
          if (opt.signal.aborted) controller.abort();
          else opt.signal.addEventListener('abort', function () { controller.abort(); }, { once: true });
        }
        if (opt.onStart) opt.onStart(controller);

        var body = {
          model: p.model,
          messages: opt.messages || A.llm.buildMessages(opt),
          temperature: opt.temperature != null ? opt.temperature : Number(A.state.settings.temperature || 0.8),
          stream: !!opt.stream
        };
        var maxKey = p.maxTokensParam || 'max_tokens';
        body[maxKey] = opt.maxTokens != null ? opt.maxTokens : Number(A.state.settings.maxTokens || 8000);
        // 关思考要在 extraBody 之前注入，这样用户在「额外请求体」里写的值能覆盖它
        if (wantsNoThink(p, body.model)) body.thinking = { type: 'disabled' };
        if (p.extraBody) {
          try { Object.assign(body, typeof p.extraBody === 'string' ? JSON.parse(p.extraBody) : p.extraBody); } catch (e) { /* 忽略 */ }
        }

        var resp;
        // 限流退避：2s / 4s / 8s，最多重试 3 次；只在还没输出任何内容时重试，避免流式内容重复拼接
        var delays = [2000, 4000, 8000], attempt = 0;
        while (true) {
          var err = null;
          try {
            resp = await fetch(url, {
              method: 'POST',
              headers: headers(p, !!opt.stream),
              body: JSON.stringify(body),
              signal: controller.signal
            });
            if (!resp.ok) {
              var txt = await resp.text().catch(function () { return ''; });
              var ge = new Error(friendlyError(resp.status, txt, p));
              ge.status = resp.status; ge.body = txt;
              throw ge;
            }
            break;
          } catch (e) {
            if (controller.signal.aborted) throw e;
            err = e;
            var described = (e.status || e.body || e.message || '').toString().indexOf('Failed to fetch') >= 0
              ? new Error(networkHint(e, p)) : e;
            if (!isRetryable(described) || attempt >= delays.length) {
              throw described === e ? e : described;
            }
            if (opt.onRetry) opt.onRetry(attempt + 1, delays[attempt], described.message || String(described));
            await sleepRetry(delays[attempt], controller.signal);
            attempt++;
          }
        }

        if (!opt.stream) {
          var data = await resp.json().catch(function (e) {
            throw new Error('返回不是合法 JSON，检查 Base URL 是否指向 /chat/completions（' + (e.message || e) + '）');
          });
          var ch0 = data.choices && data.choices[0];
          var c = ch0 && ch0.message;
          // 思考与正文必须分开：以前 content||reasoning_content 会把思维链写进正文框。
          var content = (c && c.content) || '';
          var reasoning = (c && (c.reasoning_content || c.reasoning)) || '';
          if (!content && !reasoning) throw new Error('模型返回空内容，检查模型名是否支持 chat/completions');
          return { content: String(content), reasoning: String(reasoning), usage: data.usage || null, finishReason: (ch0 && ch0.finish_reason) || null };
        }

        // ---- SSE 流式 ----
        if (!resp.body) throw new Error('该环境不支持流式读取，请在设置里关掉流式');
        var reader = resp.body.getReader();
        var decoder = new TextDecoder('utf-8');
        var buf = '', full = '', thought = '', finishReason = null, done = false;
        try {
          while (!done) {
            var chunk;
            try { chunk = await reader.read(); } catch (e) {
              if (e && e.name === 'AbortError') break;
              throw new Error('流式读取中断：' + (e.message || e));
            }
            done = chunk.done;
            if (chunk.value) buf += decoder.decode(chunk.value, { stream: !done });
            var lines = buf.split(/\r?\n/);
            buf = lines.pop() || '';
            for (var i = 0; i < lines.length; i++) {
              var line = lines[i].trim();
              if (!line || line.charAt(0) === ':') continue;
              if (line.indexOf('data:') === 0) line = line.slice(5).trim();
              else if (line.indexOf('{') !== 0) continue;
              if (line === '[DONE]') { done = true; break; }
              var json;
              try { json = JSON.parse(line); } catch (e) { continue; }
              var ch = json.choices && json.choices[0];
              if (ch && ch.finish_reason) finishReason = ch.finish_reason;
              var delta = ch && (ch.delta || ch.message);
              // 分别累加，正文只认 content；思考单独收着，供界面提示用，绝不拼进正文。
              var piece = (delta && delta.content) || '';
              var reason = (delta && (delta.reasoning_content || delta.reasoning)) || '';
              if (reason) thought += reason;
              if (piece) {
                full += piece;
                if (opt.onDelta) opt.onDelta(piece, full);
              }
              if (json.error) throw new Error(json.error.message || '流式返回错误');
            }
          }
        } finally {
          try {
            var cancelled = reader.cancel();
            if (cancelled && cancelled.catch) cancelled.catch(function () { /* 连接已关闭 */ });
          } catch (e) { /* noop */ }
        }
        if (!full && !thought && opt.onDelta === undefined) throw new Error('未收到任何内容');
        // 中止属于用户主动取消，不能伪装成一次成功生成
        return { content: full, reasoning: thought, usage: null, finishReason: finishReason, aborted: !!controller.signal.aborted };
      } finally {
        inFlight.delete(controller);
      }
    },

    /* 传 controller 只停那一个请求；不传则停掉全部（供工作流等直接调用方兜底） */
    abort: function (only) {
      if (only && typeof only.abort === 'function') {
        try { only.abort(); } catch (e) { /* noop */ }
        return;
      }
      inFlight.forEach(function (c) { try { c.abort(); } catch (e) { /* noop */ } });
      inFlight.clear();
    },
    activeCount: function () { return inFlight.size; },

    clipMiddle: clipMiddle,   // 供测试与调试直接断言截断策略
    isGateway: isGateway,
    isLocal: isLocal,

    test: async function (p) {
      var t0 = Date.now();
      try {
        var r = await A.llm.chat({
          provider: p, stream: false, maxTokens: 16, temperature: 0,
          messages: [{ role: 'user', content: '只回复两个字：可用' }]
        });
        return { ok: true, ms: Date.now() - t0, sample: r.content.slice(0, 40) };
      } catch (e) {
        return { ok: false, ms: Date.now() - t0, message: e.message || String(e) };
      }
    }
  };
})(window.App);
