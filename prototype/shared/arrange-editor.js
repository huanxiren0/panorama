/* ============================================================
 * 业务 步骤编排编辑器（共享组件）
 * 与「录制管理·覆盖已有业务」的左右编排交互一致，但不选择业务
 * （业务 已确定）。供以下入口统一调用：
 *   - 业务资产 业务 详情「修改」
 *   - 发布单 业务「修改」
 *   - 并发冲突「基于最新基线重建」
 *   - 业务影响评估 业务「修改」
 *
 * 用法：
 *   openArrangeEditor({
 *     title: '修改 业务', flowName: '用户登录流程',
 *     changeSetName: '登录模块重构（draft）',   // 可选，展示已关联发布单
 *     steps: [{type:'Page',name:'/login'}, ...], // 初始 业务 步骤（右侧）
 *     recordSteps: [...], recordLabel: '...',    // 可选：传入后左侧显示「录制流水」（可拖拽），
 *                                                 // 与录制覆盖弹框一致；不传则显示业务资产节点池
 *     onSave: function(steps){...}               // 保存回调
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
    '.ae-overlay{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9999;display:flex;align-items:center;justify-content:center;}\n' +
    '.ae-panel{width:920px;max-width:96vw;max-height:90vh;display:flex;flex-direction:column;background:#fff;border-radius:12px;box-shadow:0 20px 50px rgba(15,23,42,.25);overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;}\n' +
    '.ae-header{display:flex;align-items:center;gap:10px;padding:14px 20px;border-bottom:1px solid #e8eaed;flex-shrink:0;}\n' +
    '.ae-header h3{margin:0;font-size:15px;font-weight:600;color:#111827;}\n' +
    '.ae-flow{font-size:12px;color:#6b7280;}\n' +
    '.ae-cs-pill{font-size:11px;color:#0f6e56;background:#e3f6ec;border:1px solid #a7d9c5;border-radius:10px;padding:2px 10px;margin-left:auto;}\n' +
    '.ae-close{background:none;border:none;font-size:20px;line-height:1;color:#6b7280;cursor:pointer;padding:2px 6px;border-radius:6px;margin-left:4px;}\n' +
    '.ae-close:hover{background:#f3f4f6;color:#111827;}\n' +
    '.ae-body{flex:1;overflow-y:auto;padding:16px 20px;}\n' +
    '.ae-grid{display:grid;grid-template-columns:1fr 1fr;gap:0;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;}\n' +
    '.ae-col{padding:14px 16px;}\n' +
    '.ae-col:first-child{border-right:1px solid #e5e7eb;background:#fafbfc;}\n' +
    '.ae-col-title{font-size:12px;font-weight:600;color:#111827;margin-bottom:4px;display:flex;align-items:center;justify-content:space-between;}\n' +
    '.ae-col-hint{font-size:11px;color:#9ca3af;margin-bottom:10px;}\n' +
    '.ae-tabs{display:flex;gap:6px;margin-bottom:10px;}\n' +
    '.ae-tab{border:1px solid #d1d5db;background:#fff;color:#374151;border-radius:6px;padding:3px 12px;font-size:12px;cursor:pointer;}\n' +
    '.ae-tab.active{background:#185fa5;border-color:#185fa5;color:#fff;}\n' +
    '.ae-list{list-style:none;margin:0;padding:0;max-height:340px;overflow-y:auto;min-height:120px;}\n' +
    '.ae-item{display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:6px;font-size:13px;color:#111827;cursor:grab;border:1px solid #e5e7eb;background:#fff;margin-bottom:6px;}\n' +
    '.ae-item:hover{background:#f3f6ff;}\n' +
    '.ae-item.dragging{opacity:.4;}\n' +
    '.ae-icon{width:22px;height:22px;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;flex-shrink:0;font-family:ui-monospace,Menlo,Consolas,monospace;}\n' +
    '.ae-icon.page{background:#e6f1fb;color:#185fa5;}\n' +
    '.ae-icon.action{background:#e3f6ec;color:#0f6e56;}\n' +
    '.ae-icon.api{background:#eeedfe;color:#534ab7;}\n' +
    '.ae-icon.flow{background:#cdeee0;color:#0f6e56;}\n' +
    '.ae-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}\n' +
    '.ae-meta{font-size:11px;color:#9ca3af;font-family:ui-monospace,Menlo,Consolas,monospace;}\n' +
    '.ae-num{width:20px;height:20px;border-radius:50%;background:#f3f4f6;border:1px solid #e5e7eb;display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-weight:600;color:#6b7280;flex-shrink:0;}\n' +
    '.ae-ops{display:none;gap:3px;margin-left:auto;flex-shrink:0;}\n' +
    '.ae-item:hover .ae-ops{display:inline-flex;}\n' +
    '.ae-mini{width:20px;height:20px;border:none;background:#f3f4f6;border-radius:4px;color:#6b7280;cursor:pointer;font-size:11px;line-height:1;}\n' +
    '.ae-mini:hover{background:#e5e7eb;color:#111827;}\n' +
    '.ae-mini.del:hover{background:#fdeaea;color:#b91c1c;}\n' +
    '.ae-empty{padding:26px;text-align:center;color:#9ca3af;font-size:12px;border:1px dashed #d1d5db;border-radius:8px;}\n' +
    '.ae-drop-target{border:1px dashed #185fa5;border-radius:8px;background:#f0f6ff;}\n' +
    '.ae-col-actions{display:flex;gap:8px;margin-top:10px;}\n' +
    '.ae-btn{border:1px solid #d1d5db;background:#fff;color:#374151;border-radius:8px;padding:6px 14px;font-size:13px;cursor:pointer;}\n' +
    '.ae-btn:hover{background:#f9fafb;}\n' +
    '.ae-btn.primary{background:#185fa5;border-color:#185fa5;color:#fff;}\n' +
    '.ae-btn.primary:hover{background:#0c447c;}\n' +
    '.ae-hint{font-size:12px;color:#6b7280;padding:8px 14px;border-top:1px solid #e5e7eb;background:#fafbfc;text-align:center;}\n' +
    '.ae-footer{display:flex;justify-content:flex-end;gap:8px;padding:12px 20px;border-top:1px solid #e8eaed;flex-shrink:0;background:#fafbfc;}\n' +
    '.ae-pick-list{list-style:none;margin:0;padding:0;max-height:260px;overflow-y:auto;border:1px solid #e5e7eb;border-radius:8px;background:#fff;}\n' +
    '.ae-pick-item{display:flex;align-items:center;gap:8px;padding:7px 10px;cursor:pointer;border-bottom:1px solid #f3f4f6;}\n' +
    '.ae-pick-item:last-child{border-bottom:none;}\n' +
    '.ae-pick-item:hover{background:#f3f6ff;}\n' +
    '.ae-pick-item.checked{background:#e3f6ec;}\n' +
    '.ae-pick-item input{width:14px;height:14px;accent-color:#185fa5;}\n' +
    '.ae-search{width:100%;box-sizing:border-box;border:1px solid #d1d5db;border-radius:6px;padding:6px 10px;font-size:13px;margin-bottom:8px;outline:none;}\n' +
    '.ae-pick-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:10px;}\n' +
    '.ae-pick-panel{display:none;border:1px solid #e5e7eb;border-radius:10px;padding:12px;margin-bottom:10px;background:#fafbfc;}\n' +
    '.ae-pick-panel.open{display:block;}\n' +
    '.ae-rec-tip{display:flex;align-items:flex-start;gap:6px;font-size:11px;color:#0f6e56;background:#e3f6ec;border:1px solid #a7d9c5;border-radius:8px;padding:8px 10px;margin-bottom:10px;line-height:1.55;}\n' +
    '.ae-rec-tip svg{width:13px;height:13px;flex-shrink:0;margin-top:2px;}\n' +
    '.ae-rec-select{width:100%;box-sizing:border-box;border:1px solid #d1d5db;border-radius:6px;padding:5px 8px;font-size:12px;margin-bottom:8px;background:#fff;color:#111827;outline:none;font-family:inherit;cursor:pointer;}\n' +
    '.ae-confirm-overlay{position:fixed;inset:0;background:rgba(15,23,42,.4);z-index:10001;display:flex;align-items:center;justify-content:center;}\n' +
    '.ae-confirm{background:#fff;border-radius:12px;width:400px;max-width:92vw;box-shadow:0 20px 50px rgba(15,23,42,.3);padding:18px 20px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;}\n' +
    '.ae-confirm-title{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600;color:#111827;margin-bottom:10px;}\n' +
    '.ae-confirm-title svg{width:18px;height:18px;flex-shrink:0;color:#b91c1c;}\n' +
    '.ae-confirm-msg{font-size:13px;color:#374151;line-height:1.7;margin-bottom:18px;}\n' +
    '.ae-confirm-actions{display:flex;justify-content:flex-end;gap:8px;}\n' +
    '.ae-btn.danger{background:#b91c1c;border-color:#b91c1c;color:#fff;}\n' +
    '.ae-btn.danger:hover{background:#991b1b;}\n';

  /* 内置业务资产（与 flow-step-editor 的 lib 一致，可被 opts.lib 覆盖） */
  var DEFAULT_LIB = {
    Page:   ['/login', '/register', '/reset-password', '/dashboard', '/order/list'],
    Action: ['input #username', 'input #password', 'click #login-btn', 'input #sms-code', 'click #submit-btn'],
    Api:    ['POST /api/auth/login', 'GET /api/user/info', 'POST /api/auth/sms-code', 'POST /api/order/create', 'GET /api/order/list'],
    Flow:   ['短信验证码发送', '验证码校验', '用户注册流程']
  };

  var STATE = null;

  function iconInfo(type) {
    var map = {
      Page:  { cls: 'page',  letter: 'P' },
      Action:{ cls: 'action',letter: 'A' },
      Api:   { cls: 'api',   letter: 'R' },
      Flow:  { cls: 'flow',  letter: '\u29c9' }
    };
    return map[type] || { cls: 'action', letter: 'A' };
  }

  function renderLeft() {
    var list = document.getElementById('ae-left-list');
    if (!list) return;
    // 录制流水模式：左侧展示录制实例节点（可拖拽），与「录制管理·覆盖已有业务」一致
    if (STATE.opts.recordSteps) {
      // 支持多个录制实例（事件流）：通过下拉切换
      var insts = STATE.opts.recordInstances || [];
      var steps = insts.length ? insts[STATE.recIdx].steps : STATE.opts.recordSteps;
      var html = '';
      steps.forEach(function (s, i) {
        var ic = iconInfo(s.type);
        html += '<li class="ae-item" draggable="true" data-type="' + s.type + '" data-name="' + ESC(s.name) + '" ondragstart="window.__aeDragStart(event)" ondragend="this.classList.remove(\'dragging\')">';
        html += '<span class="ae-num">' + (i + 1) + '</span>';
        html += '<span class="ae-icon ' + ic.cls + '">' + ic.letter + '</span>';
        html += '<span class="ae-name">' + ESC(s.name) + '</span>';
        html += '<span class="ae-meta">' + s.type + '</span>';
        html += '</li>';
      });
      list.innerHTML = html || '<li class="ae-empty">无录制节点</li>';
      return;
    }
    // 业务资产节点池模式（默认）
    var tab = STATE.tab;
    var names = (STATE.lib[tab] || []);
    var html = '';
    names.forEach(function (name) {
      var ic = iconInfo(tab);
      html += '<li class="ae-item" draggable="true" data-type="' + tab + '" data-name="' + ESC(name) + '" ondragstart="window.__aeDragStart(event)" ondragend="this.classList.remove(\'dragging\')">';
      html += '<span class="ae-icon ' + ic.cls + '">' + ic.letter + '</span>';
      html += '<span class="ae-name">' + ESC(name) + '</span>';
      html += '<span class="ae-meta">' + tab + '</span>';
      html += '</li>';
    });
    list.innerHTML = html || '<li class="ae-empty">无实体</li>';
  }

  function renderRight() {
    var list = document.getElementById('ae-right-list');
    if (!list) return;
    var steps = STATE.steps;
    if (steps.length === 0) {
      list.innerHTML = '<li class="ae-empty">暂无步骤 — 从左侧拖拽节点到此处，或点击「从业务资产添加」</li>';
      return;
    }
    var html = '';
    steps.forEach(function (s, i) {
      var ic = iconInfo(s.type);
      html += '<li class="ae-item">';
      html += '<span class="ae-num">' + (i + 1) + '</span>';
      html += '<span class="ae-icon ' + ic.cls + '">' + ic.letter + '</span>';
      html += '<span class="ae-name">' + ESC(s.name) + '</span>';
      html += '<span class="ae-meta">' + s.type + '</span>';
      html += '<span class="ae-ops">';
      html += '<button class="ae-mini" title="上移" onclick="window.__aeMove(' + i + ',-1)">\u2191</button>';
      html += '<button class="ae-mini" title="下移" onclick="window.__aeMove(' + i + ',1)">\u2193</button>';
      html += '<button class="ae-mini del" title="删除" onclick="window.__aeRemove(' + i + ')">\u2715</button>';
      html += '</span>';
      html += '</li>';
    });
    list.innerHTML = html;
  }

  function renderPick() {
    var ul = document.getElementById('ae-pick-list');
    if (!ul) return;
    var q = (document.getElementById('ae-pick-search').value || '').trim().toLowerCase();
    var names = (STATE.lib[STATE.tab] || []).filter(function (n) { return !q || n.toLowerCase().indexOf(q) >= 0; });
    var html = '';
    names.forEach(function (name) {
      var ic = iconInfo(STATE.tab);
      var checked = STATE.picked.indexOf(name) >= 0;
      html += '<li class="ae-pick-item' + (checked ? ' checked' : '') + '" data-name="' + ESC(name) + '" onclick="window.__aeTogglePick(this)">';
      html += '<input type="checkbox" ' + (checked ? 'checked' : '') + '>';
      html += '<span class="ae-icon ' + ic.cls + '">' + ic.letter + '</span>';
      html += '<span class="ae-name">' + ESC(name) + '</span>';
      html += '</li>';
    });
    ul.innerHTML = html || '<li class="ae-empty">无匹配实体</li>';
  }

  function togglePickPanel(show) {
    var p = document.getElementById('ae-pick-panel');
    if (!p) return;
    p.classList.toggle('open', show);
    if (show) { STATE.picked = []; document.getElementById('ae-pick-search').value = ''; renderPick(); }
  }

  // 自定义确认弹框（层叠在编排面板之上，用于删除页面等危险操作）
  function aeConfirm(msg, onOk) {
    var ov = document.createElement('div');
    ov.className = 'ae-confirm-overlay';
    ov.innerHTML =
      '<div class="ae-confirm">' +
        '<div class="ae-confirm-title">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>' +
          '<span>删除确认</span>' +
        '</div>' +
        '<div class="ae-confirm-msg">' + ESC(msg) + '</div>' +
        '<div class="ae-confirm-actions">' +
          '<button class="ae-btn" id="ae-confirm-cancel">取消</button>' +
          '<button class="ae-btn danger" id="ae-confirm-ok">确认删除</button>' +
        '</div>' +
      '</div>';
    function closeConfirm() {
      if (ov.parentNode) ov.parentNode.removeChild(ov);
    }
    ov.addEventListener('click', function (e) { if (e.target === ov) closeConfirm(); });
    ov.querySelector('#ae-confirm-cancel').addEventListener('click', closeConfirm);
    ov.querySelector('#ae-confirm-ok').addEventListener('click', function () {
      closeConfirm();
      if (typeof onOk === 'function') onOk();
    });
    document.body.appendChild(ov);
  }

  function confirmSave() {
    var steps = STATE.steps.map(function (s) { return { type: s.type, name: s.name }; });
    var cb = STATE.opts.onSave;
    closeArrangeEditor();
    if (typeof cb === 'function') cb(steps);
  }

  function closeArrangeEditor() {
    var ov = document.getElementById('ae-overlay');
    if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
    var st = document.getElementById('ae-style');
    if (st && st.parentNode) st.parentNode.removeChild(st);
    STATE = null;
  }

  function openArrangeEditor(opts) {
    closeArrangeEditor();
    opts = opts || {};
    STATE = {
      opts: opts,
      lib: opts.lib || DEFAULT_LIB,
      tab: 'Page',
      steps: (opts.steps || []).map(function (s) { return { type: s.type, name: s.name }; }),
      picked: [],
      recIdx: 0
    };
    var style = document.createElement('style');
    style.id = 'ae-style';
    style.textContent = STYLE;
    document.head.appendChild(style);

    // 多录制实例（事件流）下拉：仅在传入 recordInstances 且多于一个时展示
    var instSelHtml = '';
    var insts = opts.recordInstances || [];
    if (insts.length > 1) {
      instSelHtml = '<select class="ae-rec-select" id="ae-rec-select" onchange="window.__aeRecSelect()">';
      insts.forEach(function (ins, i) {
        instSelHtml += '<option value="' + i + '">' + ESC(ins.label) + '</option>';
      });
      instSelHtml += '</select>';
    }

    var ov = document.createElement('div');
    ov.className = 'ae-overlay';
    ov.id = 'ae-overlay';
    ov.innerHTML =
      '<div class="ae-panel">' +
        '<div class="ae-header">' +
          '<h3>' + ESC(opts.title || '编排 业务 步骤') + '</h3>' +
          '<span class="ae-flow">' + ESC(opts.flowName || '') + '</span>' +
          (opts.changeSetName ? '<span class="ae-cs-pill">发布单：' + ESC(opts.changeSetName) + '</span>' : '') +
          '<button class="ae-close" onclick="window.__aeClose()">&times;</button>' +
        '</div>' +
        '<div class="ae-body">' +
          '<div class="ae-grid">' +
            '<div class="ae-col">' +
              (opts.recordSteps
                ? '<div class="ae-col-title">录制流水<span style="font-weight:400;font-size:11px;color:#9ca3af;">（拖拽到右侧）</span></div>' +
                  '<div class="ae-rec-tip">' +
                    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>' +
                    '<span>重新录制完成后，可在上方选择您录制的事件流（录制实例）进行编排。</span>' +
                  '</div>' +
                  instSelHtml +
                  '<div class="ae-col-hint">' + ESC(opts.recordLabel || '来自录制实例，按录制顺序排列') + '</div>' +
                  '<ul class="ae-list" id="ae-left-list"></ul>' +
                  '<div class="ae-col-actions">' +
                    '<button class="ae-btn primary" id="ae-import-all-btn" onclick="window.__aeImportAll()">&#8595; 全部导入右侧</button>' +
                  '</div>'
                : '<div class="ae-col-title">业务资产节点<span style="font-weight:400;font-size:11px;color:#9ca3af;">（拖拽到右侧）</span></div>' +
                  '<div class="ae-tabs">' +
                    '<button class="ae-tab active" data-tab="Page" onclick="window.__aeTab(\'Page\')">页面</button>' +
                    '<button class="ae-tab" data-tab="Action" onclick="window.__aeTab(\'Action\')">动作</button>' +
                    '<button class="ae-tab" data-tab="Api" onclick="window.__aeTab(\'Api\')">请求</button>' +
                    '<button class="ae-tab" data-tab="Flow" onclick="window.__aeTab(\'Flow\')">业务</button>' +
                  '</div>' +
                  '<ul class="ae-list" id="ae-left-list"></ul>') +
            '</div>' +
            '<div class="ae-col">' +
              '<div class="ae-col-title">业务 步骤<span style="font-weight:400;font-size:11px;color:#9ca3af;">（可增删排序）</span></div>' +
              '<ul class="ae-list" id="ae-right-list"></ul>' +
              '<div class="ae-col-actions">' +
                '<button class="ae-btn" onclick="window.__aeTogglePick(true)">+ 从业务资产添加</button>' +
                '<button class="ae-btn" onclick="window.__aeClear()">清空</button>' +
              '</div>' +
              '<div class="ae-pick-panel" id="ae-pick-panel">' +
                '<input class="ae-search" id="ae-pick-search" placeholder="搜索…" oninput="window.__aeSearch(this.value)">' +
                '<ul class="ae-pick-list" id="ae-pick-list"></ul>' +
                '<div class="ae-pick-actions">' +
                  '<button class="ae-btn" onclick="window.__aeTogglePick(false)">取消</button>' +
                  '<button class="ae-btn primary" onclick="window.__aeConfirmPick()">添加选中</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="ae-hint">编排结果将作为该 业务 的新版本步骤保存；实体内部改动始终保留。</div>' +
        '</div>' +
        '<div class="ae-footer">' +
          '<button class="ae-btn" onclick="window.__aeClose()">取消</button>' +
          '<button class="ae-btn primary" onclick="window.__aeSave()">保存</button>' +
        '</div>' +
      '</div>';
    ov.addEventListener('click', function (e) { if (e.target === ov) closeArrangeEditor(); });
    document.body.appendChild(ov);

    var rightList = document.getElementById('ae-right-list');
    rightList.addEventListener('dragover', function (e) { e.preventDefault(); rightList.classList.add('ae-drop-target'); });
    rightList.addEventListener('dragleave', function () { rightList.classList.remove('ae-drop-target'); });
    rightList.addEventListener('drop', function (e) {
      e.preventDefault();
      rightList.classList.remove('ae-drop-target');
      var raw = e.dataTransfer.getData('text/plain');
      if (!raw) return;
      try {
        var n = JSON.parse(raw);
        STATE.steps.push({ type: n.type, name: n.name });
        renderRight();
      } catch (err) {}
    });

    window.__aeClose = closeArrangeEditor;
    window.__aeSave = confirmSave;
    window.__aeMove = function (i, dir) {
      var j = i + dir;
      if (j < 0 || j >= STATE.steps.length) return;
      var t = STATE.steps[i]; STATE.steps[i] = STATE.steps[j]; STATE.steps[j] = t;
      renderRight();
    };
    window.__aeRemove = function (i) {
      var s = STATE.steps[i];
      if (s.type === 'Page') {
        // 计算该页面下跟随的动作/请求数量（直到下一个 Page / Flow）
        var j = i + 1;
        while (j < STATE.steps.length && (STATE.steps[j].type === 'Action' || STATE.steps[j].type === 'Api')) { j++; }
        var childCount = j - i - 1;
        var msg = childCount > 0
          ? '删除页面「' + s.name + '」将同时删除该页面下的 ' + childCount + ' 个动作/请求，确认删除？'
          : '删除页面「' + s.name + '」（该页面下暂无动作），确认删除？';
        aeConfirm(msg, function () {
          STATE.steps.splice(i, 1 + childCount);
          renderRight();
        });
      } else {
        STATE.steps.splice(i, 1);
        renderRight();
      }
    };
    window.__aeClear = function () { STATE.steps = []; renderRight(); };
    window.__aeDragStart = function (e) {
      e.dataTransfer.setData('text/plain', JSON.stringify({ type: e.target.getAttribute('data-type'), name: e.target.getAttribute('data-name') }));
      e.target.classList.add('dragging');
    };
    window.__aeTab = function (tab) {
      STATE.tab = tab;
      document.querySelectorAll('.ae-tab').forEach(function (t) { t.classList.toggle('active', t.getAttribute('data-tab') === tab); });
      renderLeft();
    };
    window.__aeRecSelect = function () {
      var sel = document.getElementById('ae-rec-select');
      if (!sel) return;
      STATE.recIdx = parseInt(sel.value, 10) || 0;
      renderLeft();
    };
    // 一键将左侧当前录制实例（事件流）全部导入右侧业务步骤（相同 type+name 去重）
    window.__aeImportAll = function () {
      var insts = STATE.opts.recordInstances || [];
      var steps = insts.length ? insts[STATE.recIdx].steps : STATE.opts.recordSteps;
      var added = 0;
      steps.forEach(function (s) {
        var dup = STATE.steps.some(function (x) { return x.type === s.type && x.name === s.name; });
        if (!dup) { STATE.steps.push({ type: s.type, name: s.name }); added++; }
      });
      renderRight();
      var btn = document.getElementById('ae-import-all-btn');
      if (btn) {
        var orig = btn.innerHTML;
        btn.innerHTML = added ? '已导入 ' + added + ' 个节点' : '无新增（均已存在）';
        btn.style.background = '#0f6e56';
        btn.style.borderColor = '#0f6e56';
        btn.style.color = '#fff';
        setTimeout(function () {
          btn.innerHTML = orig;
          btn.style.background = '';
          btn.style.borderColor = '';
          btn.style.color = '';
        }, 1600);
      }
    };
    window.__aeTogglePick = togglePickPanel;
    window.__aeSearch = function (v) { renderPick(); };
    window.__aeTogglePickItem = function (li) {
      var name = li.getAttribute('data-name');
      var p = STATE.picked.indexOf(name);
      if (p >= 0) STATE.picked.splice(p, 1); else STATE.picked.push(name);
      renderPick();
    };
    window.__aeConfirmPick = function () {
      STATE.picked.forEach(function (name) { STATE.steps.push({ type: STATE.tab, name: name }); });
      togglePickPanel(false);
      renderRight();
    };
    document.getElementById('ae-pick-list').addEventListener('click', function (e) {
      var li = e.target.closest('li[data-name]');
      if (!li) return;
      var cb = li.querySelector('input');
      if (cb) cb.checked = !cb.checked;
      window.__aeTogglePickItem(li);
    });

    renderLeft();
    renderRight();
  }

  global.openArrangeEditor = openArrangeEditor;
  global.closeArrangeEditor = closeArrangeEditor;
})(window);
