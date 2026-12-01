/* GymSales CRM – shared front-end behaviour (no build step, no dependencies beyond Bootstrap & Tom Select). */
(function () {
  'use strict';

  var meta = function (n) { var m = document.querySelector('meta[name="' + n + '"]'); return m ? m.content : ''; };
  var BASE = meta('base-path');
  var CSRF = meta('csrf-token');
  var ROUTE = meta('route-prefix') || (BASE + '/');
  // Builds a route URL that works with or without pretty URLs: route('leads/view', 'id=5')
  function route(path, query) {
    var u = ROUTE + String(path).replace(/^\//, '');
    if (query) u += (u.indexOf('?') > -1 ? '&' : '?') + query;
    return u;
  }

  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  // ------------------------------------------------------------------ toasts
  var ICONS = { success: 'fa-check', error: 'fa-xmark', warning: 'fa-exclamation', info: 'fa-info' };
  function toast(message, type) {
    type = type || 'success';
    if (type === 'danger') type = 'error';
    var stack = document.getElementById('toastStack');
    if (!stack || !message) return;
    var el = document.createElement('div');
    el.className = 'toast t-' + type;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.innerHTML = '<div class="toast-body"><span class="t-icon"><i class="fa-solid ' + (ICONS[type] || ICONS.info) + '"></i></span>' +
      '<div class="flex-grow-1">' + esc(message) + '</div><button type="button" class="btn-close btn-sm" data-bs-dismiss="toast" aria-label="Close"></button></div><div class="t-bar"></div>';
    stack.appendChild(el);
    var t = new bootstrap.Toast(el, { delay: type === 'error' ? 8000 : 5000 });
    el.addEventListener('hidden.bs.toast', function () { el.remove(); });
    t.show();
  }

  // ------------------------------------------------------------ confirmation
  function confirmBox(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var modalEl = document.getElementById('confirmModal');
      if (!modalEl) { resolve(true); return; }
      var m = bootstrap.Modal.getOrCreateInstance(modalEl);
      modalEl.querySelector('#confirmTitle').textContent = opts.title || 'Are you sure?';
      modalEl.querySelector('#confirmMessage').textContent = opts.message || '';
      var extra = modalEl.querySelector('#confirmExtra');
      extra.innerHTML = '';
      if (opts.html) extra.innerHTML = opts.html;
      if (opts.input) {
        extra.innerHTML += '<label class="form-label">' + esc(opts.input.label || 'Reason') + (opts.input.required ? ' <span class="req">*</span>' : '') + '</label>' +
          '<textarea class="form-control" rows="2" id="confirmInput" maxlength="255"></textarea><div class="invalid-feedback">Please enter a reason.</div>';
      }
      var icon = modalEl.querySelector('#confirmIcon');
      icon.className = 'confirm-icon' + (opts.danger ? ' danger' : '');
      icon.innerHTML = '<i class="fa-solid ' + (opts.danger ? 'fa-triangle-exclamation' : 'fa-circle-question') + '"></i>';
      var ok = modalEl.querySelector('#confirmOk');
      ok.textContent = opts.confirmText || 'Confirm';
      ok.className = 'btn ' + (opts.danger ? 'btn-danger' : 'btn-primary');
      var done = false;
      var onOk = function () {
        var val = true;
        if (opts.input) {
          var inp = document.getElementById('confirmInput');
          if (opts.input.required && !inp.value.trim()) { inp.classList.add('is-invalid'); inp.focus(); return; }
          val = inp.value.trim();
        }
        if (opts.collect) val = opts.collect(modalEl) || val;
        done = true; m.hide(); resolve(val);
      };
      ok.onclick = onOk;
      modalEl.addEventListener('hidden.bs.modal', function h() {
        modalEl.removeEventListener('hidden.bs.modal', h);
        if (!done) resolve(false);
      });
      m.show();
      setTimeout(function () { var i = document.getElementById('confirmInput'); if (i) i.focus(); }, 300);
    });
  }

  // ------------------------------------------------------------------- ajax
  var loader = function (on) { var l = document.getElementById('pageLoader'); if (l) l.hidden = !on; };

  function request(url, body, method) {
    loader(true);
    var opts = { method: method || (body ? 'POST' : 'GET'), headers: { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json', 'X-CSRF-Token': CSRF }, credentials: 'same-origin' };
    if (body) {
      if (!(body instanceof FormData)) {
        var fd = new FormData();
        Object.keys(body).forEach(function (k) {
          var v = body[k];
          if (Array.isArray(v)) v.forEach(function (x) { fd.append(k + '[]', x); }); else if (v !== undefined && v !== null) fd.append(k, v);
        });
        body = fd;
      }
      if (!body.has('_csrf')) body.append('_csrf', CSRF);
      opts.body = body;
    }
    return fetch(url, opts).then(function (r) {
      loader(false);
      var ct = r.headers.get('content-type') || '';
      if (ct.indexOf('application/json') === -1) {
        return r.text().then(function (t) { return { ok: r.ok, html: t, status: r.status }; });
      }
      return r.json().then(function (j) { j.status = r.status; return j; });
    }).then(function (j) {
      if (j.status === 401 && j.redirect) { window.location.href = j.redirect; }
      return j;
    }).catch(function (e) {
      loader(false);
      toast('Network error – please check your connection and try again.', 'error');
      throw e;
    });
  }

  function handleResult(j, form) {
    if (!j) return;
    if (j.ok) {
      if (j.message && !j.redirect && !j.reload) toast(j.message, 'success');
      if (j.message && (j.redirect || j.reload)) sessionStorage.setItem('crm_toast', JSON.stringify({ m: j.message, t: j.toast || 'success' }));
      if (j.warnings && j.warnings.length) sessionStorage.setItem('crm_toast_warn', j.warnings.join(' · '));
      if (j.open) { if (popupWin && !popupWin.closed) popupWin.location.href = j.open; else window.open(j.open, '_blank', 'noopener'); popupWin = null; }
      if (j.redirect) { window.location.href = j.redirect; return; }
      if (j.reload) { window.location.reload(); return; }
      if (form && form.hasAttribute('data-reset')) form.reset();
      var modal = form && form.closest('.modal');
      if (modal) bootstrap.Modal.getOrCreateInstance(modal).hide();
      document.dispatchEvent(new CustomEvent('crm:saved', { detail: j }));
    } else {
      if (popupWin && !popupWin.closed) { popupWin.close(); popupWin = null; }
      if (form && j.errors) showErrors(form, j.errors);
      toast(j.message || 'Something went wrong.', 'error');
    }
  }

  function clearErrors(form) {
    form.querySelectorAll('.is-invalid').forEach(function (el) { el.classList.remove('is-invalid'); });
    form.querySelectorAll('.invalid-feedback.js').forEach(function (el) { el.remove(); });
  }

  function showErrors(form, errors) {
    var first = null;
    Object.keys(errors).forEach(function (name) {
      var field = form.querySelector('[name="' + name + '"]') || form.querySelector('[name="' + name + '[]"]');
      if (!field) return;
      field.classList.add('is-invalid');
      var wrap = field.closest('.ts-wrapper') || field;
      var fb = document.createElement('div');
      fb.className = 'invalid-feedback js d-block';
      fb.textContent = errors[name];
      wrap.parentNode.insertBefore(fb, wrap.nextSibling);
      if (!first) first = field;
    });
    if (first) { try { first.focus({ preventScroll: false }); } catch (e) { /* noop */ } }
  }

  function setBusy(btn, busy) {
    if (!btn) return;
    if (busy) {
      btn.dataset.html = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner-border" role="status" aria-hidden="true"></span> Working…';
    } else if (btn.dataset.html) {
      btn.disabled = false;
      btn.innerHTML = btn.dataset.html;
    }
  }

  var popupWin = null;
  function submitForm(form, extra) {
    // Pre-open a tab synchronously for flows that end in window.open (avoids popup blockers).
    if (form.hasAttribute('data-popup')) {
      var ch = form.querySelector('[name="channel"]');
      if (!ch || ch.value !== 'cloud_api') { popupWin = window.open('about:blank', '_blank'); if (popupWin) popupWin.opener = null; }
    }
    var fd = new FormData(form);
    if (extra) Object.keys(extra).forEach(function (k) { fd.set(k, extra[k]); });
    var btn = form.querySelector('[type="submit"]');
    clearErrors(form);
    setBusy(btn, true);
    return request(form.action, fd).then(function (j) {
      setBusy(btn, false);
      if (j && j.duplicate) {
        var list = (j.matches || []).map(function (d) {
          return '<li><strong>' + esc(d.code) + '</strong> – ' + esc(d.name) + ' <span class="text-body-secondary">(' + esc(d.type) + ', ' + esc(d.status || '') + (d.assigned ? ', ' + esc(d.assigned) : '') + ')</span></li>';
        }).join('');
        return confirmBox({ title: 'Possible duplicate', message: j.message || 'A record with this mobile number or e-mail already exists.', html: '<ul class="small ps-3 mb-0">' + list + '</ul><p class="small text-body-secondary mt-2 mb-0">Saving anyway sends the new lead to the duplicate-review queue.</p>', confirmText: 'Save anyway' })
          .then(function (yes) { if (yes) return submitForm(form, { confirm_duplicate: '1' }); });
      }
      handleResult(j, form);
      return j;
    }, function () { setBusy(btn, false); });
  }

  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.matches('form[data-ajax]')) return;
    e.preventDefault();
    var c = form.getAttribute('data-confirm');
    if (c) {
      confirmBox({ title: form.getAttribute('data-confirm-title') || 'Please confirm', message: c, danger: form.hasAttribute('data-danger'), confirmText: form.getAttribute('data-confirm-text') })
        .then(function (yes) { if (yes) submitForm(form); });
    } else {
      submitForm(form);
    }
  });

  // [data-post]: one-click POST actions with optional confirmation / reason prompt
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-post]');
    if (!el) return;
    e.preventDefault();
    var url = el.getAttribute('data-post');
    var params = {};
    try { params = JSON.parse(el.getAttribute('data-params') || '{}'); } catch (x) { params = {}; }
    var go = function (val) {
      if (val === false) return;
      if (typeof val === 'string' && el.getAttribute('data-prompt')) params[el.getAttribute('data-prompt-name') || 'reason'] = val;
      el.classList.add('disabled');
      request(url, params).then(function (j) { el.classList.remove('disabled'); handleResult(j); }, function () { el.classList.remove('disabled'); });
    };
    var msg = el.getAttribute('data-confirm');
    var prompt = el.getAttribute('data-prompt');
    if (msg || prompt) {
      confirmBox({
        title: el.getAttribute('data-confirm-title') || 'Please confirm', message: msg || '', danger: el.hasAttribute('data-danger'),
        confirmText: el.getAttribute('data-confirm-text') || 'Confirm', input: prompt ? { label: prompt, required: !el.hasAttribute('data-prompt-optional') } : null
      }).then(go);
    } else {
      go(true);
    }
  });

  // [data-modal]: load server-rendered content into the shared modal
  function openRemoteModal(url, size) {
    var modalEl = document.getElementById('ajaxModal');
    var content = document.getElementById('ajaxModalContent');
    var dialog = modalEl.querySelector('.modal-dialog');
    dialog.className = 'modal-dialog modal-dialog-centered modal-dialog-scrollable' + (size ? ' modal-' + size : '');
    content.innerHTML = '<div class="modal-body"><div class="skeleton" style="height:18px;width:40%"></div><div class="skeleton mt-3" style="height:120px"></div></div>';
    var m = bootstrap.Modal.getOrCreateInstance(modalEl);
    m.show();
    return request(url).then(function (j) {
      if (j && j.html !== undefined) {
        content.innerHTML = j.html;
        initWidgets(content);
        content.querySelectorAll('script[data-inline]').forEach(function (s) { (new Function(s.textContent))(); });
      } else if (j && j.ok === false) {
        m.hide();
        toast(j.message || 'Could not load.', 'error');
      }
    });
  }
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-modal]');
    if (!el) return;
    e.preventDefault();
    openRemoteModal(el.getAttribute('data-modal') || el.getAttribute('href'), el.getAttribute('data-modal-size'));
  });

  // Clickable table rows
  document.addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-href]');
    if (!tr || e.target.closest('a, button, input, select, label, .dropdown, textarea')) return;
    if (e.ctrlKey || e.metaKey) window.open(tr.getAttribute('data-href'), '_blank'); else window.location.href = tr.getAttribute('data-href');
  });

  // ------------------------------------------------------- duplicate checks
  var dupTimer;
  document.addEventListener('input', function (e) {
    var inp = e.target;
    if (!inp.matches('[data-dup-check]')) return;
    clearTimeout(dupTimer);
    dupTimer = setTimeout(function () {
      var form = inp.closest('form');
      var box = form && form.querySelector('.dup-warning');
      if (!box) return;
      var mobile = (form.querySelector('[name="mobile"]') || {}).value || '';
      var email = (form.querySelector('[name="email"]') || {}).value || '';
      var exclude = (form.querySelector('[name="id"]') || {}).value || '';
      if (mobile.replace(/\D/g, '').length < 10 && email.indexOf('@') === -1) { box.hidden = true; return; }
      request(route('leads/check-duplicate', 'mobile=' + encodeURIComponent(mobile) + '&email=' + encodeURIComponent(email) + '&exclude=' + encodeURIComponent(exclude)))
        .then(function (j) {
          if (j && j.matches && j.matches.length) {
            box.innerHTML = '<strong><i class="fa-solid fa-triangle-exclamation"></i> Possible duplicate:</strong> ' + j.matches.map(function (d) {
              return '<a href="' + esc(d.url) + '" target="_blank" rel="noopener">' + esc(d.code) + ' – ' + esc(d.name) + '</a>';
            }).join(', ');
            box.hidden = false;
          } else { box.hidden = true; }
        });
    }, 450);
  });

  // ----------------------------------------------------------- global search
  var gs = document.getElementById('globalSearch');
  var gsr = document.getElementById('globalSearchResults');
  if (gs && gsr) {
    var gsTimer, gsIdx = -1;
    var gsItems = function () { return gsr.querySelectorAll('.search-item'); };
    gs.addEventListener('input', function () {
      clearTimeout(gsTimer);
      var q = gs.value.trim();
      if (q.length < 2) { gsr.hidden = true; return; }
      gsTimer = setTimeout(function () {
        request(route('search', 'q=' + encodeURIComponent(q))).then(function (j) {
          gsIdx = -1;
          if (!j || !j.groups || !j.groups.length) {
            gsr.innerHTML = '<div class="p-4 text-center text-body-secondary small">No matches for “' + esc(q) + '”.</div>';
          } else {
            gsr.innerHTML = j.groups.map(function (g) {
              return '<div class="search-group small-caps">' + esc(g.label) + '</div>' + g.items.map(function (it) {
                return '<a class="search-item" href="' + esc(it.url) + '"><span class="si-icon"><i class="' + esc(g.icon) + '"></i></span><span class="min-w-0"><strong>' + esc(it.title) + '</strong><small>' + esc(it.sub || '') + '</small></span></a>';
              }).join('');
            }).join('') + '<a class="search-item justify-content-center small" href="' + route('search/all', 'q=' + encodeURIComponent(q)) + '">See all results</a>';
          }
          gsr.hidden = false;
        });
      }, 250);
    });
    gs.addEventListener('keydown', function (e) {
      var items = gsItems();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!items.length) return;
        gsIdx = (gsIdx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items.forEach(function (it, i) { it.classList.toggle('active', i === gsIdx); });
        items[gsIdx].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (gsIdx >= 0 && items[gsIdx]) window.location.href = items[gsIdx].href;
        else if (gs.value.trim().length >= 2) window.location.href = route('search/all', 'q=' + encodeURIComponent(gs.value.trim()));
      } else if (e.key === 'Escape') { gsr.hidden = true; gs.blur(); }
    });
    document.addEventListener('click', function (e) { if (!e.target.closest('.global-search')) gsr.hidden = true; });
    document.addEventListener('keydown', function (e) {
      if (e.key === '/' && !e.target.closest('input, textarea, select, [contenteditable]')) { e.preventDefault(); gs.focus(); }
    });
  }

  // ------------------------------------------------------------ notifications
  var bell = document.getElementById('notifBell');
  function setUnread(n) {
    var c = document.getElementById('notifCount');
    if (!c) return;
    c.hidden = !n; c.textContent = n > 99 ? '99+' : n;
  }
  if (bell) {
    bell.addEventListener('show.bs.dropdown', function () {
      var list = document.getElementById('notifList');
      request(route('notifications/latest')).then(function (j) {
        if (!j || !j.items) return;
        setUnread(j.unread);
        if (!j.items.length) { list.innerHTML = '<div class="empty-state py-4"><div class="empty-icon"><i class="fa-regular fa-bell"></i></div><h6>All caught up</h6><p>No notifications yet.</p></div>'; return; }
        list.innerHTML = j.items.map(function (n) {
          return '<a class="notif-item' + (n.is_read ? '' : ' unread') + '" href="' + esc(n.url) + '" data-nid="' + n.id + '"><span class="ni-icon"><i class="' + esc(n.icon) + '"></i></span><span class="min-w-0"><strong>' + esc(n.title) + '</strong><span class="d-block small text-truncate-2">' + esc(n.message || '') + '</span><small>' + esc(n.ago) + '</small></span></a>';
        }).join('');
      });
    });
    document.addEventListener('click', function (e) {
      var item = e.target.closest('.notif-item[data-nid]');
      if (item) { request(route('notifications/read'), { id: item.getAttribute('data-nid') }); }
    });
    var markAll = document.getElementById('notifMarkAll');
    if (markAll) markAll.addEventListener('click', function () {
      request(route('notifications/read-all'), {}).then(function (j) {
        if (j && j.ok) { setUnread(0); document.querySelectorAll('.notif-item.unread').forEach(function (x) { x.classList.remove('unread'); }); }
      });
    });
    setInterval(function () {
      if (document.hidden) return;
      fetch(route('notifications/count'), { headers: { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json' }, credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (j && typeof j.unread === 'number') setUnread(j.unread); }).catch(function () { });
    }, 60000);
  }

  // ------------------------------------------------------------- widgets
  function initWidgets(root) {
    root = root || document;
    if (window.TomSelect) {
      root.querySelectorAll('select[data-search]:not(.tomselected)').forEach(function (s) {
        new TomSelect(s, { allowEmptyOption: true, maxOptions: 500, plugins: s.multiple ? ['remove_button'] : [], dropdownParent: s.closest('.modal') ? null : 'body' });
      });
      root.querySelectorAll('select[data-remote]:not(.tomselected)').forEach(function (s) {
        var url = s.getAttribute('data-remote');
        new TomSelect(s, {
          valueField: 'value', labelField: 'text', searchField: ['text', 'sub'], maxOptions: 30, loadThrottle: 250, preload: 'focus',
          load: function (q, cb) { request(url + (url.indexOf('?') > -1 ? '&' : '?') + 'q=' + encodeURIComponent(q)).then(function (j) { cb((j && j.items) || []); }, function () { cb(); }); },
          render: {
            option: function (d) { return '<div>' + esc(d.text) + (d.sub ? '<small>' + esc(d.sub) + '</small>' : '') + '</div>'; },
            item: function (d) { return '<div>' + esc(d.text) + '</div>'; },
            no_results: function () { return '<div class="no-results p-2 small text-body-secondary">No matches</div>'; }
          },
          onChange: function () { s.dispatchEvent(new Event('change', { bubbles: true })); }
        });
      });
    }
    root.querySelectorAll('[data-bs-toggle="tooltip"]').forEach(function (el) { bootstrap.Tooltip.getOrCreateInstance(el); });
  }
  window.addEventListener('DOMContentLoaded', function () { initWidgets(document); });

  // Bulk selection tables
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.matches('[data-check-all]')) {
      var table = t.closest('table');
      table.querySelectorAll('input[data-row-check]').forEach(function (c) { c.checked = t.checked; });
    }
    if (t.matches('[data-check-all], input[data-row-check]')) {
      var card = t.closest('[data-bulk-scope]') || document;
      var ids = Array.prototype.map.call(card.querySelectorAll('input[data-row-check]:checked'), function (c) { return c.value; });
      var bar = card.querySelector('.bulk-bar');
      if (bar) {
        bar.classList.toggle('show', ids.length > 0);
        var cnt = bar.querySelector('[data-bulk-count]');
        if (cnt) cnt.textContent = ids.length;
        bar.querySelectorAll('input[name="ids"]').forEach(function (i) { i.value = ids.join(','); });
      }
    }
    if (t.matches('select[data-autosubmit], input[data-autosubmit]')) t.form.submit();
    if (t.matches('select[data-range]')) {
      var custom = t.form.querySelector('[data-custom-range]');
      if (t.value === 'custom' && custom) custom.hidden = false; else t.form.submit();
    }
  });

  // Password visibility toggles
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-toggle-password]');
    if (!b) return;
    var inp = b.parentNode.querySelector('input');
    inp.type = inp.type === 'password' ? 'text' : 'password';
    b.innerHTML = '<i class="fa-regular ' + (inp.type === 'password' ? 'fa-eye' : 'fa-eye-slash') + '"></i>';
  });

  // Copy-to-clipboard buttons
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-copy]');
    if (!b) return;
    navigator.clipboard.writeText(b.getAttribute('data-copy')).then(function () { toast('Copied to clipboard.', 'info'); });
  });

  // Lead timeline: choosing "Call" asks for the call outcome; the note becomes optional
  document.addEventListener('change', function (e) {
    var sel = e.target.closest('[data-call-toggle]');
    if (!sel) return;
    var form = sel.form, isCall = sel.value === 'call';
    var out = form.querySelector('[data-call-outcome]'), txt = form.querySelector('[data-note-text]');
    if (out) { out.classList.toggle('d-none', !isCall); out.required = isCall; }
    if (txt) { txt.required = !isCall; txt.placeholder = isCall ? 'Call notes (optional)' : 'What was discussed? Next steps?'; }
  });

  // Topbar shadow on scroll
  var tb = document.querySelector('.topbar');
  if (tb) window.addEventListener('scroll', function () { tb.classList.toggle('scrolled', window.scrollY > 4); }, { passive: true });

  // Flash messages (server-side and after AJAX redirects)
  window.addEventListener('DOMContentLoaded', function () {
    (window.__flash || []).forEach(function (f) { toast(f.message, f.type); });
    var s = sessionStorage.getItem('crm_toast');
    if (s) { sessionStorage.removeItem('crm_toast'); try { var o = JSON.parse(s); toast(o.m, o.t); } catch (x) { /* noop */ } }
    var w = sessionStorage.getItem('crm_toast_warn');
    if (w) { sessionStorage.removeItem('crm_toast_warn'); toast(w, 'warning'); }
  });

  window.App = { route: route, toast: toast, confirm: confirmBox, request: request, handle: handleResult, submit: submitForm, modal: openRemoteModal, init: initWidgets, esc: esc, base: BASE, csrf: CSRF };
})();
