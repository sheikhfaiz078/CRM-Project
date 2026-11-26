/* WhatsApp hub: live inbox, automation builder and "Connect with Facebook" (Embedded Signup). */
(function () {
  'use strict';
  var esc = function (s) { return window.App ? App.esc(s) : String(s); };

  function fill(body, values) {
    return String(body).replace(/\{\{(\d+)\}\}/g, function (m, n) { var v = values[parseInt(n, 10) - 1]; return v ? v : m; });
  }

  // ------------------------------------------------------------------ inbox
  function initInbox() {
    var box = document.getElementById('waInbox');
    if (!box || !box.dataset.wa) return;
    var list = document.getElementById('waMessages');
    var form = document.getElementById('waComposer');
    var last = parseInt(box.dataset.last || '0', 10);
    var busy = false;
    var scrollDown = function () { list.scrollTop = list.scrollHeight; };
    scrollDown();

    function setMode(mode) {
      document.getElementById('waFree').hidden = mode !== 'free';
      document.getElementById('waTpl').hidden = mode !== 'template';
      var ta = form.querySelector('textarea[name="text"]');
      if (mode === 'free' && ta) ta.focus();
    }
    form.addEventListener('click', function (e) {
      var b = e.target.closest('[data-wa-mode]');
      if (b) setMode(b.getAttribute('data-wa-mode'));
    });

    // Template variables, prefilled from the contact's CRM data.
    var sel = document.getElementById('waTplSelect');
    var paramsBox = document.getElementById('waTplParams');
    var preview = document.getElementById('waTplPreview');
    var templates = window.__waTemplates || [], vars = window.__waVars || {};
    function tpl() { var id = sel ? parseInt(sel.value || '0', 10) : 0; return templates.filter(function (t) { return t.id === id; })[0]; }
    function drawParams() {
      var t = tpl();
      paramsBox.innerHTML = '';
      preview.hidden = !t;
      if (!t) return;
      for (var i = 0; i < t.n; i++) {
        var key = t.defaults[i] || '';
        paramsBox.insertAdjacentHTML('beforeend', '<div class="col-md-6"><div class="input-group input-group-sm"><span class="input-group-text">{{' + (i + 1) + '}}</span>' +
          '<input class="form-control" name="params[]" maxlength="200" required value="' + esc(vars[key] || '') + '" aria-label="Variable ' + (i + 1) + '"></div></div>');
      }
      updatePreview();
    }
    function updatePreview() {
      var t = tpl();
      if (!t) return;
      var vals = Array.prototype.map.call(paramsBox.querySelectorAll('input'), function (x) { return x.value; });
      preview.textContent = fill(t.body, vals);
    }
    if (sel) { sel.addEventListener('change', drawParams); paramsBox.addEventListener('input', updatePreview); }

    form.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && e.target.name === 'text') { e.preventDefault(); form.requestSubmit(); }
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (busy) return;
      var fd = new FormData();
      fd.append('wa', box.dataset.wa);
      var templateMode = !document.getElementById('waTpl').hidden;
      if (templateMode) {
        if (!sel || !sel.value) { App.toast('Choose a template first.', 'warning'); return; }
        fd.append('template_id', sel.value);
        paramsBox.querySelectorAll('input').forEach(function (x) { fd.append('params[]', x.value); });
      } else {
        var ta = form.querySelector('textarea[name="text"]');
        if (!ta.value.trim()) return;
        fd.append('text', ta.value);
      }
      busy = true;
      var btns = form.querySelectorAll('button[type="submit"]');
      btns.forEach(function (b) { b.disabled = true; });
      App.request(box.dataset.replyUrl, fd).then(function (j) {
        busy = false;
        btns.forEach(function (b) { b.disabled = false; });
        if (j && j.ok) {
          var ta = form.querySelector('textarea[name="text"]');
          if (ta && !templateMode) ta.value = '';
          if (templateMode && sel) { sel.value = ''; drawParams(); }
          poll();
        } else {
          App.handle(j);
        }
      }, function () { busy = false; btns.forEach(function (b) { b.disabled = false; }); });
    });

    function poll() {
      var url = box.dataset.threadUrl + (box.dataset.threadUrl.indexOf('?') > -1 ? '&' : '?') + 'wa=' + encodeURIComponent(box.dataset.wa) + '&after=' + last;
      fetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json' } })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (!j || !j.ok) return;
          if (j.html) {
            var empty = list.querySelector('[data-empty]');
            if (empty) empty.remove();
            var nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 120;
            list.insertAdjacentHTML('beforeend', j.html);
            if (nearBottom) scrollDown();
          }
          last = j.last || last;
          var icons = { sent: 'fa-check', delivered: 'fa-check-double', read: 'fa-check-double is-read', failed: 'fa-circle-exclamation is-failed' };
          Object.keys(j.statuses || {}).forEach(function (id) {
            var el = list.querySelector('[data-status-for="' + id + '"]');
            if (el && icons[j.statuses[id]]) el.className = 'fa-solid ' + icons[j.statuses[id]] + ' wa-tick';
          });
          var freeBtn = form.querySelector('[data-wa-mode="free"]');
          if (j.window && document.getElementById('waFree').hidden && !freeBtn) setMode('free');
        })
        .catch(function () { /* offline: try again next tick */ });
    }
    setInterval(function () { if (!document.hidden) poll(); }, 6000);
  }

  // ------------------------------------------------------- automation builder
  function initBuilder() {
    var form = document.getElementById('waAutoForm');
    if (!form || !window.__waAuto) return;
    var data = window.__waAuto;
    var wrap = document.getElementById('waSteps');
    var tplEl = document.getElementById('waStepTpl');
    var trigger = document.getElementById('waTrigger');
    var seq = 0;
    var statusLabel = { APPROVED: 'approved', PENDING: 'waiting for Meta', REJECTED: 'rejected', DRAFT: 'not submitted', PAUSED: 'paused', DISABLED: 'disabled', IN_APPEAL: 'in appeal' };

    function tplById(id) { return data.templates.filter(function (t) { return t.id === parseInt(id || '0', 10); })[0]; }

    function renderVars(step, keep) {
      var box = step.querySelector('.wa-step-vars');
      var t = tplById(step.querySelector('[data-f="template_id"]').value);
      var idx = step.dataset.idx;
      box.innerHTML = '';
      var prev = step.querySelector('[data-preview]');
      prev.hidden = !t;
      if (!t) return;
      prev.textContent = t.body;
      for (var i = 0; i < t.n; i++) {
        var cur = (keep && keep[i]) || t.defaults[i] || '';
        var opts = Object.keys(data.vars).map(function (k) { return '<option value="' + k + '"' + (k === cur ? ' selected' : '') + '>' + esc(data.vars[k]) + '</option>'; }).join('');
        box.insertAdjacentHTML('beforeend', '<div class="col-md-6"><div class="input-group input-group-sm"><span class="input-group-text">{{' + (i + 1) + '}}</span>' +
          '<select class="form-select" name="steps[' + idx + '][params][]" aria-label="Variable ' + (i + 1) + '"><option value="">Choose…</option>' + opts + '</select></div></div>');
      }
    }

    function applyAction(step) {
      var action = step.querySelector('[data-f="action"]').value;
      step.querySelectorAll('[data-show]').forEach(function (el) { el.hidden = el.getAttribute('data-show').split(' ').indexOf(action) === -1; });
    }

    function renumber() {
      var upcoming = trigger.value === 'followup_upcoming';
      Array.prototype.forEach.call(wrap.children, function (s, i) {
        s.querySelector('.wa-step-num').textContent = 'Step ' + (i + 1);
        s.querySelector('[data-timing-label]').textContent = upcoming ? 'How long before the follow-up' : (i === 0 ? 'Wait after it starts' : 'Wait after the previous step');
      });
      document.getElementById('waTimingHint').textContent = upcoming ? 'Each step is timed before the follow-up' : 'Steps run in order; 0 minutes = immediately';
      document.querySelectorAll('[data-cond]').forEach(function (el) { el.hidden = el.getAttribute('data-cond').split(' ').indexOf(trigger.value) === -1; });
    }

    function addStep(s) {
      s = s || { delay_value: 0, delay_unit: 'minutes', action: 'send_contact', recipient: 'owner', template_id: null, params: [], message: '' };
      var frag = tplEl.content.cloneNode(true);
      var step = frag.querySelector('.wa-step');
      var idx = seq++;
      step.dataset.idx = idx;
      step.querySelectorAll('[data-f]').forEach(function (el) { el.name = 'steps[' + idx + '][' + el.getAttribute('data-f') + ']'; });
      var tsel = step.querySelector('[data-f="template_id"]');
      tsel.innerHTML = '<option value="">Choose a template…</option>' + data.templates.map(function (t) {
        return '<option value="' + t.id + '">' + esc(t.name) + ' (' + (statusLabel[t.status] || t.status.toLowerCase()) + ')</option>';
      }).join('');
      step.querySelector('[data-f="delay_value"]').value = s.delay_value;
      step.querySelector('[data-f="delay_unit"]').value = s.delay_unit;
      step.querySelector('[data-f="action"]').value = s.action;
      step.querySelector('[data-f="recipient"]').value = s.recipient && s.recipient !== 'contact' ? s.recipient : 'owner';
      step.querySelector('[data-f="message"]').value = s.message || '';
      if (s.template_id) tsel.value = String(s.template_id);
      wrap.appendChild(frag);
      applyAction(step);
      renderVars(step, s.params);
      renumber();
    }

    wrap.addEventListener('change', function (e) {
      var step = e.target.closest('.wa-step');
      if (!step) return;
      if (e.target.matches('[data-f="action"]')) applyAction(step);
      if (e.target.matches('[data-f="template_id"]')) renderVars(step, null);
    });
    wrap.addEventListener('click', function (e) {
      if (!e.target.closest('[data-remove-step]')) return;
      e.target.closest('.wa-step').remove();
      renumber();
    });
    document.getElementById('waAddStep').addEventListener('click', function () { addStep(null); });
    trigger.addEventListener('change', renumber);
    (data.steps.length ? data.steps : [null]).forEach(addStep);
  }

  // --------------------------------------------- Connect with Facebook (Embedded Signup)
  function initFacebook() {
    var btn = document.getElementById('waFbConnect');
    if (!btn || btn.disabled) return;
    var status = document.getElementById('waFbStatus');
    var session = {};
    window.addEventListener('message', function (event) {
      if (!/(^|\.)facebook\.com$/.test(new URL(event.origin).hostname)) return;
      try {
        var d = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (!d || d.type !== 'WA_EMBEDDED_SIGNUP') return;
        if (d.event === 'FINISH' || d.event === 'FINISH_ONLY_WABA' || d.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING') {
          session = d.data || {};
        } else if (d.event === 'CANCEL') {
          status.textContent = 'Sign-up was closed' + (d.data && d.data.current_step ? ' at step “' + d.data.current_step + '”' : '') + '.';
        } else if (d.event === 'ERROR') {
          status.textContent = 'Facebook reported an error: ' + ((d.data && d.data.error_message) || 'unknown');
        }
      } catch (x) { /* not ours */ }
    });
    window.fbAsyncInit = function () {
      FB.init({ appId: btn.dataset.appId, autoLogAppEvents: true, xfbml: false, version: btn.dataset.version });
    };
    var s = document.createElement('script');
    s.src = 'https://connect.facebook.net/en_US/sdk.js';
    s.async = true; s.defer = true; s.crossOrigin = 'anonymous';
    document.head.appendChild(s);

    function finish(code, tries) {
      if (!session.waba_id && tries < 10) { setTimeout(function () { finish(code, tries + 1); }, 400); return; }
      status.textContent = 'Finishing the connection…';
      App.request(btn.dataset.url, { code: code, waba_id: session.waba_id || '', phone_number_id: session.phone_number_id || '' }).then(function (j) {
        status.textContent = '';
        App.handle(j);
      });
    }
    btn.addEventListener('click', function () {
      if (!window.FB) { App.toast('Facebook is still loading. Try again in a moment (and allow pop-ups for this site).', 'warning'); return; }
      session = {};
      status.textContent = 'Complete the steps in the Facebook window…';
      FB.login(function (response) {
        if (response && response.authResponse && response.authResponse.code) {
          finish(response.authResponse.code, 0);
        } else {
          status.textContent = 'The Facebook window was closed before finishing.';
        }
      }, { config_id: btn.dataset.configId, response_type: 'code', override_default_response_type: true, extras: { setup: {}, featureType: '', sessionInfoVersion: '3' } });
    });
  }

  document.addEventListener('DOMContentLoaded', function () { initInbox(); initBuilder(); initFacebook(); });
})();
