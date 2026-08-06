/* ============================================================
 * Flow 步骤编辑器（共享组件）
 * 供「录制管理·保存业务」「业务资产·Flow 修改」「发布单·Flow 修改」
 * 三处入口统一调用：编辑 Flow 步骤序列，可添加/移除/排序
 * Page、Action、Api、子 Flow（Composite Flow 复合步骤）。
 *
 * 用法：
 *   openFlowStepEditor({
 *     title: '保存业务', flowName: '用户登录流程',
 *     steps: [{type:'Page',name:'/login'}, ...],   // 可选，默认空
 *     lib: {...},                                   // 可选，覆盖内置业务资产
 *     saveMode: 'save' | 'newOrOverride',
 *     onSave: function(steps){},                    // saveMode='save'
 *     onNewBusiness: function(steps){},             // newOrOverride
 *     onOverrideBusiness: function(steps){}         // newOrOverride
 *   });
 * ============================================================ */
(function (global) {
  'use strict';

  var ESC = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };

  var STYLE = '\n' +
    '.fse-overlay{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9999;display:flex;align-items:center;justify-content:center;}\n' +
    '.fse-panel{width:820px;max-width:94vw;max-height:88vh;display:flex;flex-direction:column;background:#fff;border-radius:12px;box-shadow:0 20px 50px rgba(15,23,42,.25);overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;}\n' +
    '.fse-header{display:flex;align-items:center;justify-content:space-between;padding:14px 20px;border-bottom:1px solid #e8eaed;flex-shrink:0;}\n' +
    '.fse-header h3{margin:0;font-size:15px;font-weight:600;color:#111827;}\n' +
    '.fse-header-sub{font-size:12px;color:#6b7280;margin-left:10px;font-weight:400;}\n' +
    '.fse-close{background:none;border:none;font-size:20px;line-height:1;color:#6b7280;cursor:pointer;padding:2px 6px;border-radius:6px;}\n' +
    '.fse-close:hover{background:#f3f4f6;color:#111827;}\n' +
    '.fse-body{flex:1;overflow-y:auto;padding:16px 20px;}\n' +
    '.fse-steps-head{font-size:13px;color:#111827;font-weight:600;margin-bottom:4px;}\n' +
    '.fse-steps-hint{font-size:12px;color:#6b7280;margin-bottom:12px;}\n' +
    '.fse-list{list-style:none;margin:0 0 12px;padding:0;}\n' +
    '.fse-step{display:flex;align-items:center;gap:10px;padding:8px 12px;border:1px solid #e5e7eb;border-radius:8px;margin-bottom:6px;background:#fff;transition:border-color .15s;}\n' +
    '.fse-step:hover{border-color:#9ca3af;}\n' +
    '.fse-step.flow{background:#f2fbf7;border-color:#a7d9c5;}\n' +
    '.fse-step-icon{width:24px;height:24px;border-radius:5px;display:inline-flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;flex-shrink:0;font-family:ui-monospace,Menlo,Consolas,monospace;}\n' +
    '.fse-step-icon.page{background:#e6f1fb;color:#185fa5;}\n' +
    '.fse-step-icon.action{background:#e3f6ec;color:#0f6e56;}\n' +
    '.fse-step-icon.api{background:#eeedfe;color:#534ab7;}\n' +
    '.fse-step-icon.flow{background:#cdeee0;color:#0f6e56;}\n' +
    '.fse-step-name{flex:1;min-width:0;font-size:13px;color:#111827;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}\n' +
    '.fse-name-input{flex:1;min-width:0;font-size:13px;color:#111827;border:1px solid #185fa5;border-radius:4px;padding:3px 8px;outline:none;background:#fff;box-sizing:border-box;}\n' +
    '.fse-step-meta{font-size:11px;color:#6b7280;flex-shrink:0;}\n' +
    '.fse-ver{font-size:11px;color:#0f6e56;background:#e3f6ec;border:1px solid #a7d9c5;border-radius:10px;padding:1px 8px;flex-shrink:0;}\n' +
    '.fse-step-actions{display:flex;gap:2px;flex-shrink:0;align-items:center;}\n' +
    '.fse-mini{width:22px;height:22px;border:none;background:none;border-radius:4px;color:#6b7280;cursor:pointer;font-size:12px;line-height:1;}\n' +
    '.fse-mini:hover{background:#f3f4f6;color:#111827;}\n' +
    '.fse-mini.danger:hover{background:#fdeaea;color:#b91c1c;}\n' +
    '.fse-inner{list-style:none;margin:-4px 0 8px;padding:10px 14px 10px 46px;background:#f6f8fa;border:1px dashed #c9ced6;border-radius:8px;font-size:12px;color:#374151;}\n' +
    '.fse-inner li{display:flex;gap:8px;padding:2px 0;}\n' +
    '.fse-inner .fl{width:16px;height:16px;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;font-size:9px;font-weight:700;flex-shrink:0;color:#fff;}\n' +
    '.fse-inner .fl.page{background:#378add;}.fse-inner .fl.action{background:#1d9e75;}.fse-inner .fl.api{background:#7f77dd;}.fse-inner .fl.flow{background:#1d9e75;}\n' +
    '.fse-inner .fl.fs{background:#888780;}\n' +
    '.fse-inner .s-empty{color:#9ca3af;}\n' +
    '.fse-toolbar{display:flex;align-items:center;gap:10px;margin-bottom:12px;}\n' +
    '.fse-btn{border:1px solid #d1d5db;background:#fff;color:#374151;border-radius:8px;padding:6px 14px;font-size:13px;cursor:pointer;}\n' +
    '.fse-btn:hover{background:#f9fafb;}\n' +
    '.fse-btn.primary{background:#185fa5;border-color:#185fa5;color:#fff;}\n' +
    '.fse-btn.primary:hover{background:#0c447c;}\n' +
    '.fse-btn.teal{background:#0f6e56;border-color:#0f6e56;color:#fff;}\n' +
    '.fse-btn.teal:hover{background:#085041;}\n' +
    '.fse-toolbar-hint{font-size:12px;color:#6b7280;}\n' +
    '.fse-add-panel{border:1px solid #e5e7eb;border-radius:10px;padding:12px;margin-bottom:12px;background:#fafbfc;}\n' +
    '.fse-tabs{display:flex;gap:6px;margin-bottom:10px;}\n' +
    '.fse-tab{border:1px solid #d1d5db;background:#fff;color:#374151;border-radius:6px;padding:4px 14px;font-size:12px;cursor:pointer;}\n' +
    '.fse-tab.active{background:#185fa5;border-color:#185fa5;color:#fff;}\n' +
    '.fse-search{width:100%;box-sizing:border-box;border:1px solid #d1d5db;border-radius:6px;padding:6px 10px;font-size:13px;margin-bottom:8px;outline:none;}\n' +
    '.fse-search:focus{border-color:#185fa5;}\n' +
    '.fse-pick-list{list-style:none;margin:0 0 8px;padding:0;max-height:180px;overflow-y:auto;border:1px solid #e5e7eb;border-radius:8px;background:#fff;}\n' +
    '.fse-pick-item{display:flex;align-items:center;gap:8px;padding:7px 10px;cursor:pointer;border-bottom:1px solid #f3f4f6;}\n' +
    '.fse-pick-item:last-child{border-bottom:none;}\n' +
    '.fse-pick-item:hover{background:#f3f6ff;}\n' +
    '.fse-pick-item.off{opacity:.45;cursor:not-allowed;background:#f9fafb;}\n' +
    '.fse-pick-item input{width:14px;height:14px;accent-color:#185fa5;cursor:pointer;}\n' +
    '.fse-pick-item .nm{flex:1;font-size:13px;color:#111827;}\n' +
    '.fse-pick-item .mt{font-size:11px;color:#6b7280;}\n' +
    '.fse-add-actions{display:flex;justify-content:flex-end;gap:8px;}\n' +
    '.fse-footer{display:flex;justify-content:flex-end;gap:8px;padding:12px 20px;border-top:1px solid #e8eaed;flex-shrink:0;background:#fafbfc;}\n' +
    '.fse-empty{padding:28px;text-align:center;color:#9ca3af;font-size:13px;border:1px dashed #d1d5db;border-radius:8px;}\n';

  /* ---- 内置业务资产（mock，可被 opts.lib 覆盖） ---- */
  var DEFAULT_LIB = {
    pages: [
      { id: 1, name: '/login' },
      { id: 2, name: '/register' },
      { id: 3, name: '/reset-password' },
      { id: 4, name: '/dashboard' },
      { id: 5, name: '/order/list' }
    ],
    actions: [
      { id: 101, name: 'input #username' },
      { id: 102, name: 'input #password' },
      { id: 103, name: 'click #login-btn' },
      { id: 104, name: 'input #sms-code' },
      { id: 105, name: 'click #submit-btn' }
    ],
    apis: [
      { id: 201, name: 'POST /api/auth/login' },
      { id: 202, name: 'GET /api/user/info' },
      { id: 203, name: 'POST /api/auth/sms-code' },
      { id: 204, name: 'POST /api/order/create' },
      { id: 205, name: 'GET /api/order/list' }
    ],
    flows: [
      { id: 301, name: '短信验证码发送', version: 'v2.1.0',
        steps: [{ t: 'page', n: '/sms' }, { t: 'action', n: 'input #sms-code' }, { t: 'api', n: 'POST /api/auth/sms-code' }] },
      { id: 302, name: '验证码校验', version: 'v1.4.0',
        steps: [{ t: 'api', n: 'POST /api/auth/verify' }, { t: 'action', n: 'click #verify-btn' }] },
      { id: 303, name: '用户注册流程', version: 'v1.3.0',
        steps: [{ t: 'page', n: '/register' }, { t: 'action', n: 'input #username' }, { t: 'action', n: 'input #password' }, { t: 'api', n: 'POST /api/auth/register' }] }
    ]
  };

  var STATE = null; // { opts, steps, tab, query, picked }

  function fmtFlowInner(flow) {
    if (!flow || !flow.steps) return '<li class="s-empty">无内部步骤</li>';
    return flow.steps.map(function (s) {
      var fl = s.t === 'page' ? 'P' : s.t === 'api' ? 'R' : 'A';
      return '<li><span class="fl ' + s.t + '">' + fl + '</span><span>' + ESC(s.n) + '</span></li>';
    }).join('');
  }

  function stepMeta(step) {
    if (step.type === 'Flow') {
      return '<span class="fse-ver">' + ESC(step.version || '-') + '</span>';
    }
    return '<span class="fse-step-meta">' + ESC(step.type) + '</span>';
  }

  function renderSteps() {
    var list = document.getElementById('fse-list');
    if (!list) return;
    var html = '';
    STATE.steps.forEach(function (s, i) {
      var iconCls = s.type === 'Flow' ? 'flow' : s.type.toLowerCase();
      var icon = s.type === 'Page' ? 'P' : s.type === 'Api' ? 'R' : s.type === 'Flow' ? '\u29c9' : 'A';
      html += '<li class="fse-step ' + (s.type === 'Flow' ? 'flow' : '') + '" data-idx="' + i + '">';
      html += '<span class="fse-step-icon ' + iconCls + '">' + icon + '</span>';
      if (s.editing) {
        html += '<input class="fse-name-input" data-idx="' + i + '" value="' + ESC(s.name) + '" data-orig="' + ESC(s.name) + '">';
      } else {
        html += '<span class="fse-step-name">' + ESC(s.name) + '</span>';
      }
      html += stepMeta(s);
      html += '<span class="fse-step-actions">';
      if (s.type === 'Flow') {
        html += '<button class="fse-mini" title="展开预览内部步骤" data-act="expand">\u25be</button>';
      }
      html += '<button class="fse-mini" title="编辑名称" data-act="edit">\u270e</button>';
      html += '<button class="fse-mini" title="上移" data-act="up">\u2191</button>';
      html += '<button class="fse-mini" title="下移" data-act="down">\u2193</button>';
      html += '<button class="fse-mini danger" title="移除" data-act="remove">\u2715</button>';
      html += '</span></li>';
      if (s.type === 'Flow' && s.expanded) {
        var libFlow = (STATE.lib.flows || []).filter(function (f) { return f.name === s.name; })[0];
        html += '<li class="fse-inner" data-inner="' + i + '">' + fmtFlowInner(libFlow) + '</li>';
      }
    });
    list.innerHTML = html || '<div class="fse-empty">尚未添加步骤 — 点击「+ 添加步骤」从业务资产或子 Flow 中选择</div>';
    var head = document.getElementById('fse-steps-head');
    if (head) head.textContent = '步骤序列（' + STATE.steps.length + ' 步）';
  }

  function renderPicks() {
    var ul = document.getElementById('fse-pick-list');
    if (!ul) return;
    var tab = STATE.tab, q = STATE.query.trim().toLowerCase();
    var src = STATE.lib[tab === 'Flow' ? 'flows' : (tab.toLowerCase() + 's')] || [];
    var html = '';
    var flowNames = STATE.steps.filter(function (s) { return s.type === 'Flow'; }).map(function (s) { return s.name; });
    src.forEach(function (it) {
      var label = tab === 'Flow' ? it.name : it.name;
      if (q && label.toLowerCase().indexOf(q) < 0) return;
      var isSelf = tab === 'Flow' && (it.name === STATE.opts.flowName);
      var already = tab === 'Flow' && flowNames.indexOf(it.name) >= 0;
      var off = isSelf || already;
      var checked = STATE.picked.indexOf(it.id) >= 0;
      var meta = tab === 'Flow' ? ('基线 ' + it.version + ' · ' + it.steps.length + ' 步') : (it.id ? '' : '');
      var tip = isSelf ? '（当前编辑中的 Flow，不可选）' : already ? '（已添加，不可重复）' : '';
      html += '<li class="fse-pick-item' + (off ? ' off' : '') + '" data-id="' + it.id + '">';
      html += '<input type="checkbox" data-id="' + it.id + '"' + (checked ? ' checked' : '') + (off ? ' disabled' : '') + '>';
      html += '<span class="nm">' + ESC(label) + tip + '</span>';
      html += '<span class="mt">' + ESC(meta) + '</span>';
      html += '</li>';
    });
    ul.innerHTML = html || '<li class="s-empty" style="padding:16px;text-align:center;color:#9ca3af;">无匹配项</li>';
  }

  function toggleAddPanel() {
    var p = document.getElementById('fse-add-panel');
    if (!p) return;
    p.style.display = p.style.display === 'none' ? '' : 'none';
    if (p.style.display !== 'none') renderPicks();
  }

  function commitNameEdit(idx, val, cancel) {
    var s = STATE.steps[idx];
    if (!s || !s.editing) return;
    if (!cancel) {
      var v = String(val == null ? '' : val).trim();
      if (v) s.name = v;
    }
    s.editing = false;
    renderSteps();
  }

  function addPickedToSteps() {
    var tab = STATE.tab;
    var src = STATE.lib[tab === 'Flow' ? 'flows' : (tab.toLowerCase() + 's')] || [];
    src.forEach(function (it) {
      if (STATE.picked.indexOf(it.id) >= 0) {
        if (tab === 'Flow') {
          STATE.steps.push({ type: 'Flow', name: it.name, version: it.version, expanded: false });
        } else {
          STATE.steps.push({ type: tab, name: it.name });
        }
      }
    });
    STATE.picked = [];
    STATE.query = '';
    var search = document.getElementById('fse-search');
    if (search) search.value = '';
    toggleAddPanel();
    renderSteps();
  }

  function confirmSave() {
    var steps = STATE.steps.map(function (s) { return { type: s.type, name: s.name, version: s.version || null }; });
    var cb = STATE.opts.onSave;
    closeFlowStepEditor();
    if (typeof cb === 'function') cb(steps);
  }

  function confirmNew() {
    var steps = STATE.steps.map(function (s) { return { type: s.type, name: s.name, version: s.version || null }; });
    var cb = STATE.opts.onNewBusiness;
    closeFlowStepEditor();
    if (typeof cb === 'function') cb(steps);
  }

  function confirmOverride() {
    var steps = STATE.steps.map(function (s) { return { type: s.type, name: s.name, version: s.version || null }; });
    var cb = STATE.opts.onOverrideBusiness;
    closeFlowStepEditor();
    if (typeof cb === 'function') cb(steps);
  }

  function closeFlowStepEditor() {
    var ov = document.getElementById('fse-overlay');
    if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
    var st = document.getElementById('fse-style');
    if (st && st.parentNode) st.parentNode.removeChild(st);
    STATE = null;
  }

  function openFlowStepEditor(opts) {
    closeFlowStepEditor();
    opts = opts || {};
    STATE = {
      opts: opts,
      lib: opts.lib || DEFAULT_LIB,
      steps: (opts.steps || []).map(function (s) {
        return { type: s.type, name: s.name, version: s.version, expanded: false };
      }),
      tab: 'Page',
      query: '',
      picked: []
    };
    var style = document.createElement('style');
    style.id = 'fse-style';
    style.textContent = STYLE;
    document.head.appendChild(style);

    var saveBtns = '';
    if (opts.saveMode === 'newOrOverride') {
      saveBtns = '<button class="fse-btn" onclick="window.__fseConfirmNew()">新增业务</button>' +
                 '<button class="fse-btn teal" onclick="window.__fseConfirmOverride()">覆盖已有业务</button>';
    } else {
      saveBtns = '<button class="fse-btn primary" onclick="window.__fseConfirmSave()">保存</button>';
    }

    var ov = document.createElement('div');
    ov.className = 'fse-overlay';
    ov.id = 'fse-overlay';
    ov.innerHTML =
      '<div class="fse-panel">' +
        '<div class="fse-header"><h3>' + ESC(opts.title || 'Flow 步骤编辑') +
          '<span class="fse-header-sub">' + (opts.flowName ? ESC(opts.flowName) : '') + '</span></h3>' +
          '<button class="fse-close" onclick="window.__fseClose()">&times;</button></div>' +
        '<div class="fse-body">' +
          '<div class="fse-steps-head" id="fse-steps-head">步骤序列（0 步）</div>' +
          '<div class="fse-steps-hint">可添加、移除、排序 Page / Action / Api / 子 Flow 步骤；子 Flow 以复合步骤插入并固定其版本。</div>' +
          '<ul class="fse-list" id="fse-list"></ul>' +
          '<div class="fse-toolbar">' +
            '<button class="fse-btn" onclick="window.__fseToggleAdd()">+ 添加步骤</button>' +
            '<span class="fse-toolbar-hint">从业务资产选择现有 Page / Action / Api，或从 Flow 库选择子 Flow</span>' +
          '</div>' +
          '<div class="fse-add-panel" id="fse-add-panel" style="display:none">' +
            '<div class="fse-tabs">' +
              '<button class="fse-tab active" data-tab="Page" onclick="window.__fseTab(\'Page\')">Page</button>' +
              '<button class="fse-tab" data-tab="Action" onclick="window.__fseTab(\'Action\')">Action</button>' +
              '<button class="fse-tab" data-tab="Api" onclick="window.__fseTab(\'Api\')">Api</button>' +
              '<button class="fse-tab" data-tab="Flow" onclick="window.__fseTab(\'Flow\')">子 Flow</button>' +
            '</div>' +
            '<input class="fse-search" id="fse-search" placeholder="搜索名称..." oninput="window.__fseSearch(this.value)">' +
            '<ul class="fse-pick-list" id="fse-pick-list"></ul>' +
            '<div class="fse-add-actions">' +
              '<button class="fse-btn" onclick="window.__fseToggleAdd()">取消</button>' +
              '<button class="fse-btn primary" onclick="window.__fseConfirmAdd()">添加选中</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="fse-footer">' +
          '<button class="fse-btn" onclick="window.__fseClose()">取消</button>' + saveBtns +
        '</div>' +
      '</div>';
    ov.addEventListener('click', function (e) { if (e.target === ov) closeFlowStepEditor(); });
    document.body.appendChild(ov);

    /* 事件委托：步骤行操作 */
    var list = document.getElementById('fse-list');
    list.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-act]');
      if (!btn) return;
      var li = btn.closest('li[data-idx]');
      var idx = parseInt(li.getAttribute('data-idx'), 10);
      var act = btn.getAttribute('data-act');
      if (act === 'up' && idx > 0) {
        var t = STATE.steps[idx - 1]; STATE.steps[idx - 1] = STATE.steps[idx]; STATE.steps[idx] = t;
      } else if (act === 'down' && idx < STATE.steps.length - 1) {
        var t2 = STATE.steps[idx + 1]; STATE.steps[idx + 1] = STATE.steps[idx]; STATE.steps[idx] = t2;
      } else if (act === 'remove') {
        STATE.steps.splice(idx, 1);
      } else if (act === 'expand') {
        STATE.steps[idx].expanded = !STATE.steps[idx].expanded;
      } else if (act === 'edit') {
        STATE.steps[idx].editing = true;
        renderSteps();
        var inp = list.querySelector('.fse-name-input[data-idx="' + idx + '"]');
        if (inp) { inp.focus(); inp.select(); }
        return;
      }
      renderSteps();
    });
    /* 名称编辑：回车提交 / Esc 取消 / 失焦提交 */
    list.addEventListener('keydown', function (e) {
      if (!e.target.classList || !e.target.classList.contains('fse-name-input')) return;
      var idx = parseInt(e.target.getAttribute('data-idx'), 10);
      if (e.key === 'Enter') { e.preventDefault(); commitNameEdit(idx, e.target.value, false); }
      else if (e.key === 'Escape') { commitNameEdit(idx, '', true); }
    });
    list.addEventListener('blur', function (e) {
      var t = e.target;
      if (!t.classList || !t.classList.contains('fse-name-input')) return;
      var idx = parseInt(t.getAttribute('data-idx'), 10);
      setTimeout(function () { commitNameEdit(idx, t.value, false); }, 0);
    }, true);
    var pickList = document.getElementById('fse-pick-list');
    pickList.addEventListener('click', function (e) {
      var li = e.target.closest('li[data-id]');
      if (!li) return;
      var id = parseInt(li.getAttribute('data-id'), 10);
      var cb = li.querySelector('input[type=checkbox]');
      if (cb && !cb.disabled) {
        cb.checked = !cb.checked;
        var p = STATE.picked.indexOf(id);
        if (cb.checked && p < 0) STATE.picked.push(id);
        if (!cb.checked && p >= 0) STATE.picked.splice(p, 1);
      }
    });

    window.__fseClose = closeFlowStepEditor;
    window.__fseToggleAdd = toggleAddPanel;
    window.__fseConfirmAdd = addPickedToSteps;
    window.__fseConfirmSave = confirmSave;
    window.__fseConfirmNew = confirmNew;
    window.__fseConfirmOverride = confirmOverride;
    window.__fseTab = function (tab) {
      STATE.tab = tab;
      var tabs = document.querySelectorAll('.fse-tab');
      tabs.forEach(function (t) { t.classList.toggle('active', t.getAttribute('data-tab') === tab); });
      renderPicks();
    };
    window.__fseSearch = function (v) { STATE.query = v; renderPicks(); };

    renderSteps();
  }

  global.openFlowStepEditor = openFlowStepEditor;
  global.closeFlowStepEditor = closeFlowStepEditor;
})(window);
