/* Quotation builder. Local maths gives instant feedback; the server (/quotations/calc) is the authority. */
(function () {
  'use strict';
  var form = document.getElementById('qbForm');
  if (!form) return;
  var tbody = document.getElementById('qbRows');
  var tpl = document.getElementById('qbRowTpl');
  var chargeGst = form.dataset.chargeGst || '18';
  var companyState = form.dataset.companyState;
  var roundOff = form.dataset.round === '1';
  var seq = 0;
  var dirty = false;

  var money = function (v) { return '₹ ' + (Number(v) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var num = function (v) { v = String(v == null ? '' : v).replace(/[,\s₹]/g, ''); return isFinite(parseFloat(v)) ? parseFloat(v) : 0; };
  var gstKey = function (v) { var n = Number(v); return String(n % 1 === 0 ? n : n); };

  function supplyType() {
    var pos = form.querySelector('[name="place_of_supply"]').value;
    return pos === companyState ? 'intra' : 'inter';
  }

  function setType(tr, type) {
    tr.classList.toggle('charge', type === 'charge');
    tr.classList.toggle('optional', type === 'optional');
    tr.querySelector('[data-picker]').hidden = type === 'charge';
    var disc = tr.querySelector('[data-f="discount_value"]');
    disc.disabled = type === 'charge'; if (type === 'charge') disc.value = 0;
    tr.querySelector('[data-f="discount_type"]').disabled = type === 'charge';
  }

  function addRow(data) {
    data = data || {};
    var frag = tpl.content.cloneNode(true);
    var tr = frag.querySelector('tr');
    var i = seq++;
    tr.querySelectorAll('[data-f]').forEach(function (el) {
      var f = el.getAttribute('data-f');
      if (f !== 'picker') el.name = 'items[' + i + '][' + f + ']';
      if (data[f] !== undefined && data[f] !== null && f !== 'picker') {
        el.value = f === 'gst_rate' ? gstKey(data[f]) : (f === 'qty' || f === 'unit_price' || f === 'discount_value' ? String(Number(data[f])) : data[f]);
      }
    });
    tbody.appendChild(tr);
    var type = data.item_type || 'product';
    tr.querySelector('[data-f="item_type"]').value = type;
    if (type === 'charge' && data.gst_rate === undefined) tr.querySelector('[data-f="gst_rate"]').value = gstKey(chargeGst);
    setType(tr, type);
    var picker = tr.querySelector('[data-f="picker"]');
    if (window.TomSelect) {
      new TomSelect(picker, {
        valueField: 'value', labelField: 'text', searchField: ['text', 'sub'], maxOptions: 25, loadThrottle: 250, preload: false, dropdownParent: 'body',
        load: function (q, cb) { App.request(window.__qbLookup.products + (window.__qbLookup.products.indexOf('?') > -1 ? '&' : '?') + 'q=' + encodeURIComponent(q)).then(function (j) { cb((j && j.items) || []); }, function () { cb(); }); },
        render: {
          option: function (d) { return '<div><strong>' + App.esc(d.text) + '</strong><small>' + App.esc(d.sub) + '</small></div>'; },
          item: function (d) { return '<div>' + App.esc(d.text) + '</div>'; },
          no_results: function () { return '<div class="p-2 small text-body-secondary">No products found – type the item manually below.</div>'; }
        },
        onChange: function (val) {
          var d = this.options[val];
          if (!d) return;
          var tier = (document.getElementById('priceTier') || {}).value || 'price';
          var price = d[tier] != null && d[tier] > 0 ? d[tier] : d.price;
          var set = function (f, v) { tr.querySelector('[data-f="' + f + '"]').value = v == null ? '' : v; };
          set('product_id', d.value); set('name', d.name); set('description', d.description); set('sku', d.sku); set('hsn_code', d.hsn); set('unit', d.unit || 'Nos');
          set('unit_price', price); set('gst_rate', gstKey(d.gst));
          tr.querySelector('[data-stock]').textContent = d.available + ' available in stock';
          this.clear(true);
          // Retail list: take the best pricing-rule price for this customer and quantity.
          tr.dataset.autoPrice = tier === 'price' ? '1' : '0';
          if (tier === 'price') rulePrice(tr);
          recalc();
        }
      });
    }
    return tr;
  }

  // ---- pricing rules: best price for the chosen customer/lead and quantity ----
  function target() {
    var c = form.querySelector('[name="customer_id"]'), l = form.querySelector('[name="lead_id"]');
    return { customer_id: c ? c.value : '', lead_id: l ? l.value : '' };
  }
  function rulePrice(tr) {
    var g = function (f) { return tr.querySelector('[data-f="' + f + '"]').value; };
    var pid = g('product_id');
    if (!pid || !window.__qbLookup.price) return;
    var t = target();
    var q = 'product_id=' + encodeURIComponent(pid) + '&qty=' + encodeURIComponent(g('qty') || '1')
      + '&customer_id=' + encodeURIComponent(t.customer_id) + '&lead_id=' + encodeURIComponent(t.lead_id);
    App.request(window.__qbLookup.price + (window.__qbLookup.price.indexOf('?') > -1 ? '&' : '?') + q).then(function (j) {
      if (!j || !j.ok || tr.dataset.autoPrice !== '1') return;
      tr.querySelector('[data-f="unit_price"]').value = String(Number(j.price));
      var limits = [j.min != null ? 'min ' + money(j.min) : '', j.max != null ? 'max ' + money(j.max) : ''].filter(Boolean).join(', ');
      tr.querySelector('[data-price-note]').textContent = (j.rule ? j.reason + ' (list ' + money(j.list) + ')' : 'List price') + (limits ? ' · allowed ' + limits : '');
      recalc();
    }, function () {});
  }
  var qtyTimers = new WeakMap();
  tbody.addEventListener('input', function (e) {
    var tr = e.target.closest('tr');
    if (!tr) return;
    if (e.target.matches('[data-f="unit_price"]')) { tr.dataset.autoPrice = '0'; tr.querySelector('[data-price-note]').textContent = 'Price entered by hand'; }
    if (e.target.matches('[data-f="qty"]') && tr.dataset.autoPrice === '1') {
      clearTimeout(qtyTimers.get(tr));
      qtyTimers.set(tr, setTimeout(function () { rulePrice(tr); }, 350));
    }
  });

  // ---- local calculation (mirror of Gst::calculate, integer paise) ----
  function localCalc() {
    var supply = supplyType();
    var rows = Array.prototype.slice.call(tbody.querySelectorAll('tr'));
    var lines = rows.map(function (tr) {
      var g = function (f) { return tr.querySelector('[data-f="' + f + '"]').value; };
      var type = g('item_type');
      var qty = num(g('qty')), price = num(g('unit_price')), rate = num(g('gst_rate'));
      var dType = g('discount_type'), dVal = type === 'charge' ? 0 : Math.max(0, num(g('discount_value')));
      var gross = Math.round(qty * price * 100);
      var disc = dType === 'amount' ? Math.min(Math.round(dVal * 100), gross) : Math.round(gross * Math.min(dVal, 100) / 100);
      return { tr: tr, type: type, rate: rate, gross: gross, disc: disc, net: gross - disc, alloc: 0 };
    });
    var base = lines.reduce(function (s, l) { return s + (l.type === 'product' ? l.net : 0); }, 0);
    var odType = form.querySelector('[name="overall_discount_type"]').value;
    var odVal = Math.max(0, num(form.querySelector('[name="overall_discount_value"]').value));
    if (base > 0 && odVal > 0) {
      var od = odType === 'percent' ? Math.round(base * Math.min(odVal, 100) / 100) : Math.min(Math.round(odVal * 100), base);
      var prods = lines.filter(function (l) { return l.type === 'product' && l.net > 0; });
      var rem = od;
      prods.forEach(function (l, i) {
        var share = i === prods.length - 1 ? rem : Math.round(od * l.net / base);
        share = Math.min(share, l.net, rem); l.alloc = share; rem -= share;
      });
    }
    var t = { subtotal: 0, discount_total: 0, charges_total: 0, taxable_amount: 0, cgst_amount: 0, sgst_amount: 0, igst_amount: 0 };
    lines.forEach(function (l) {
      var taxable = l.net - l.alloc, c = 0, s = 0, ig = 0;
      if (supply === 'intra') { c = Math.round(taxable * l.rate / 200); s = c; } else { ig = Math.round(taxable * l.rate / 100); }
      l.tr.querySelector('[data-line-total]').textContent = money((taxable + c + s + ig) / 100);
      l.tr.querySelector('[data-line-tax]').textContent = (c + s + ig) ? 'incl. ' + money((c + s + ig) / 100) + ' GST' : '';
      if (l.type === 'optional') return;
      if (l.type === 'product') { t.subtotal += l.gross; t.discount_total += l.disc + l.alloc; } else { t.charges_total += taxable; }
      t.taxable_amount += taxable; t.cgst_amount += c; t.sgst_amount += s; t.igst_amount += ig;
    });
    var before = t.taxable_amount + t.cgst_amount + t.sgst_amount + t.igst_amount;
    var grand = roundOff ? Math.round(before / 100) * 100 : before;
    var out = {};
    Object.keys(t).forEach(function (k) { out[k] = t[k] / 100; });
    out.round_off = (grand - before) / 100; out.grand_total = grand / 100;
    return { totals: out, supply: supply };
  }

  function paint(totals, supply) {
    Object.keys(totals).forEach(function (k) {
      var el = document.querySelector('#qbTotals [data-t="' + k + '"]');
      if (el) el.textContent = (k === 'discount_total' && totals[k] ? '− ' : '') + money(totals[k]);
    });
    document.querySelectorAll('#qbTotals [data-intra]').forEach(function (r) { r.hidden = supply !== 'intra'; });
    document.querySelectorAll('#qbTotals [data-inter]').forEach(function (r) { r.hidden = supply === 'intra'; });
    var pos = form.querySelector('[name="place_of_supply"]');
    document.getElementById('qbSupplyHint').textContent = supply === 'intra' ? 'Intra-state: CGST + SGST' : 'Inter-state: IGST';
    if (pos) pos.title = document.getElementById('qbSupplyHint').textContent;
  }

  var serverTimer;
  function serverCheck() {
    clearTimeout(serverTimer);
    var badge = document.getElementById('qbVerified');
    badge.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Checking with server…';
    serverTimer = setTimeout(function () {
      var fd = new FormData(form);
      fetch(form.dataset.calcUrl, { method: 'POST', body: fd, credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'application/json', 'X-CSRF-Token': App.csrf } })
        .then(function (r) { return r.json(); }).then(function (j) {
          if (!j || !j.ok) { badge.innerHTML = '<span class="text-danger">Could not verify totals.</span>'; return; }
          paint(j.totals, j.supply_type);
          var rows = tbody.querySelectorAll('tr');
          var flags = j.price_flags || {};
          Array.prototype.forEach.call(rows, function (tr, i) {
            var w = tr.querySelector('[data-price-warn]');
            if (!w) return;
            w.textContent = flags[i] ? flags[i] + (j.can_approve ? '. Saving records your approval.' : '. A manager must approve this price.') : '';
          });
          if (j.errors && j.errors.length) {
            badge.innerHTML = '<span class="text-danger"><i class="fa-solid fa-triangle-exclamation"></i> ' + App.esc(j.errors[0]) + '</span>';
          } else {
            badge.innerHTML = '<span class="text-success"><i class="fa-solid fa-circle-check"></i> Totals verified by server</span>';
          }
          void rows;
        }).catch(function () { badge.innerHTML = '<span class="text-body-secondary">Offline – totals will be verified on save.</span>'; });
    }, 450);
  }

  function recalc() {
    var r = localCalc();
    paint(r.totals, r.supply);
    serverCheck();
  }

  // ---- events ----
  document.querySelectorAll('[data-add]').forEach(function (b) {
    b.addEventListener('click', function () {
      var type = b.getAttribute('data-add');
      var tr = addRow({ item_type: type, name: b.getAttribute('data-name') || '', qty: 1, unit_price: 0, gst_rate: type === 'charge' ? chargeGst : 18, unit: type === 'charge' ? 'Job' : 'Nos' });
      var focus = type === 'charge' ? tr.querySelector('[data-f="' + (b.getAttribute('data-name') ? 'unit_price' : 'name') + '"]') : tr.querySelector('.ts-control input') || tr.querySelector('[data-f="name"]');
      if (focus) focus.focus();
      recalc();
    });
  });
  tbody.addEventListener('input', function () { dirty = true; recalc(); });
  tbody.addEventListener('change', function (e) {
    if (e.target.matches('[data-f="item_type"]')) setType(e.target.closest('tr'), e.target.value);
    dirty = true; recalc();
  });
  tbody.addEventListener('click', function (e) {
    var rm = e.target.closest('[data-remove]');
    if (!rm) return;
    rm.closest('tr').remove();
    if (!tbody.querySelector('tr')) addRow({ item_type: 'product' });
    recalc();
  });
  form.querySelectorAll('[data-recalc], [name="place_of_supply"]').forEach(function (el) { el.addEventListener('input', recalc); el.addEventListener('change', recalc); });

  // Choosing a customer/lead on a new quotation reloads the builder pre-filled with billing details.
  var tType = document.getElementById('targetType');
  var tSel = document.getElementById('targetSelect');
  if (tType && tSel) {
    var mount = function () {
      var holder = document.getElementById('targetPick');
      if (tSel.tomselect) tSel.tomselect.destroy();
      holder.innerHTML = '<select name="' + (tType.value === 'lead' ? 'lead_id' : 'customer_id') + '" id="targetSelect" placeholder="Search by name, mobile or ID"></select>';
      tSel = document.getElementById('targetSelect');
      tSel.setAttribute('data-remote', tType.value === 'lead' ? window.__qbLookup.leads : window.__qbLookup.customers);
      App.init(holder);
      tSel.addEventListener('change', function () {
        if (!tSel.value) return;
        var hasItems = Array.prototype.some.call(tbody.querySelectorAll('[data-f="name"]'), function (n) { return n.value.trim() !== ''; });
        if (!hasItems && !dirty) window.location.href = App.route('quotations/create', (tType.value === 'lead' ? 'lead_id=' : 'customer_id=') + encodeURIComponent(tSel.value));
      });
    };
    tType.addEventListener('change', mount);
    document.addEventListener('DOMContentLoaded', mount);
  }

  document.addEventListener('DOMContentLoaded', function () {
    var items = window.__qbItems || [];
    if (items.length) items.forEach(addRow); else addRow({ item_type: 'product' });
    recalc();
  });
})();
