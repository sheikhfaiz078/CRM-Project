/* Dashboard charts – all figures come from /dashboard/data (live MySQL queries). */
(function () {
  'use strict';
  var C = { accent: '#B99B72', accent2: '#D8C6A5', ink: '#292720', body: '#68645B', muted: '#8F8A80', line: '#E9E1D5', success: '#66866A', warning: '#D29A48', danger: '#C86E65', info: '#8295A5' };
  var PALETTE = ['#B99B72', '#66866A', '#8295A5', '#D29A48', '#C86E65', '#9C8A6E', '#7C9A80', '#A39A8B', '#8E7B9A', '#C9A86A', '#5F7486', '#BFA98A'];
  var inr = function (v) {
    v = Number(v) || 0;
    if (Math.abs(v) >= 1e7) return '₹' + (v / 1e7).toFixed(2).replace(/\.?0+$/, '') + ' Cr';
    if (Math.abs(v) >= 1e5) return '₹' + (v / 1e5).toFixed(2).replace(/\.?0+$/, '') + ' L';
    return '₹' + Math.round(v).toLocaleString('en-IN');
  };
  var inrFull = function (v) { return '₹ ' + (Number(v) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };

  function setup() {
    Chart.defaults.font.family = "'Manrope', system-ui, sans-serif";
    Chart.defaults.font.size = 12;
    Chart.defaults.color = C.muted;
    Chart.defaults.borderColor = C.line;
    Chart.defaults.plugins.legend.labels.usePointStyle = true;
    Chart.defaults.plugins.legend.labels.boxWidth = 8;
    Chart.defaults.plugins.legend.labels.padding = 14;
    Chart.defaults.plugins.tooltip.backgroundColor = '#292720';
    Chart.defaults.plugins.tooltip.padding = 10;
    Chart.defaults.plugins.tooltip.cornerRadius = 10;
    Chart.defaults.plugins.tooltip.titleFont = { weight: '700' };
    Chart.defaults.maintainAspectRatio = false;
    Chart.defaults.animation.duration = 500;
  }

  function empty(canvas, msg) {
    var box = canvas.parentNode;
    box.innerHTML = '<div class="empty-state py-5"><div class="empty-icon"><i class="fa-solid fa-chart-simple"></i></div><h6>No data for this period</h6><p>' + (msg || 'Figures appear here as records are added.') + '</p></div>';
  }
  var sum = function (a) { return (a || []).reduce(function (s, x) { return s + (Number(x) || 0); }, 0); };
  var grid = { color: '#F1ECE3', drawTicks: false };
  var noGrid = { display: false };

  function render(d) {
    var el;
    el = document.getElementById('chLeadTrend');
    if (el) {
      if (!sum(d.leadTrend.leads) && !sum(d.leadTrend.converted)) empty(el); else new Chart(el, {
        type: 'line',
        data: { labels: d.leadTrend.labels, datasets: [
          { label: 'New leads', data: d.leadTrend.leads, borderColor: C.accent, backgroundColor: 'rgba(185,155,114,.14)', fill: true, tension: .35, pointRadius: 0, pointHoverRadius: 4, borderWidth: 2 },
          { label: 'Converted', data: d.leadTrend.converted, borderColor: C.success, backgroundColor: C.success, tension: .35, pointRadius: 0, pointHoverRadius: 4, borderWidth: 2 },
          { label: 'Lost', data: d.leadTrend.lost, borderColor: C.danger, borderDash: [4, 4], tension: .35, pointRadius: 0, pointHoverRadius: 4, borderWidth: 1.5 }
        ] },
        options: { interaction: { mode: 'index', intersect: false }, scales: { x: { grid: noGrid, ticks: { maxTicksLimit: 10 } }, y: { beginAtZero: true, grid: grid, ticks: { precision: 0 } } } }
      });
    }
    el = document.getElementById('chSources');
    if (el) {
      if (!sum(d.sources.data)) empty(el); else new Chart(el, {
        type: 'doughnut',
        data: { labels: d.sources.labels, datasets: [{ data: d.sources.data, backgroundColor: PALETTE, borderColor: '#fff', borderWidth: 2 }] },
        options: { cutout: '64%', plugins: { legend: { position: 'bottom' } } }
      });
    }
    el = document.getElementById('chRevenue');
    if (el) {
      if (!sum(d.revenue.booked) && !sum(d.revenue.collected)) empty(el); else new Chart(el, {
        type: 'bar',
        data: { labels: d.revenue.labels, datasets: [
          { label: 'Orders booked', data: d.revenue.booked, backgroundColor: C.accent, borderRadius: 6, maxBarThickness: 26 },
          { label: 'Collected', data: d.revenue.collected, backgroundColor: C.success, borderRadius: 6, maxBarThickness: 26 }
        ] },
        options: { scales: { x: { grid: noGrid }, y: { beginAtZero: true, grid: grid, ticks: { callback: inr } } }, plugins: { tooltip: { callbacks: { label: function (c) { return c.dataset.label + ': ' + inrFull(c.raw); } } } } }
      });
    }
    el = document.getElementById('chOrderStatus');
    if (el) {
      if (!sum(d.orderStatus.data)) empty(el); else new Chart(el, {
        type: 'doughnut',
        data: { labels: d.orderStatus.labels, datasets: [{ data: d.orderStatus.data, backgroundColor: PALETTE, borderColor: '#fff', borderWidth: 2 }] },
        options: { cutout: '60%', plugins: { legend: { position: 'bottom' } } }
      });
    }
    el = document.getElementById('chExecs');
    if (el) {
      if (!d.execs.labels.length) empty(el, 'Add sales executives under Sales Team.'); else new Chart(el, {
        type: 'bar',
        data: { labels: d.execs.labels, datasets: [
          { label: 'Order value', data: d.execs.revenue, backgroundColor: C.accent, borderRadius: 6, yAxisID: 'y', maxBarThickness: 28 },
          { label: 'Leads assigned', data: d.execs.leads, type: 'line', borderColor: C.info, backgroundColor: C.info, yAxisID: 'y1', tension: .3, pointRadius: 3 }
        ] },
        options: { scales: { x: { grid: noGrid }, y: { beginAtZero: true, grid: grid, ticks: { callback: inr } }, y1: { beginAtZero: true, position: 'right', grid: noGrid, ticks: { precision: 0 } } },
          plugins: { tooltip: { callbacks: { label: function (c) { return c.dataset.yAxisID === 'y' ? 'Order value: ' + inrFull(c.raw) : 'Leads: ' + c.raw; } } } } }
      });
    }
    el = document.getElementById('chCollection');
    if (el) {
      if (!sum(d.revenue.invoiced) && !sum(d.revenue.collected)) empty(el); else new Chart(el, {
        type: 'line',
        data: { labels: d.revenue.labels, datasets: [
          { label: 'Invoiced', data: d.revenue.invoiced, borderColor: C.ink, backgroundColor: C.ink, tension: .3, pointRadius: 2, borderWidth: 2 },
          { label: 'Collected', data: d.revenue.collected, borderColor: C.success, backgroundColor: 'rgba(102,134,106,.12)', fill: true, tension: .3, pointRadius: 2, borderWidth: 2 }
        ] },
        options: { interaction: { mode: 'index', intersect: false }, scales: { x: { grid: noGrid }, y: { beginAtZero: true, grid: grid, ticks: { callback: inr } } }, plugins: { tooltip: { callbacks: { label: function (c) { return c.dataset.label + ': ' + inrFull(c.raw); } } } } }
      });
    }
    el = document.getElementById('chCampaigns');
    if (el) {
      if (!d.campaigns.labels.length) empty(el, 'Create campaigns and link leads to them.'); else new Chart(el, {
        type: 'bar',
        data: { labels: d.campaigns.labels, datasets: [
          { label: 'Leads', data: d.campaigns.leads, backgroundColor: C.accent, borderRadius: 6, yAxisID: 'y', maxBarThickness: 26 },
          { label: 'Spend', data: d.campaigns.spend, backgroundColor: C.accent2, borderRadius: 6, yAxisID: 'y1', maxBarThickness: 26 }
        ] },
        options: { scales: { x: { grid: noGrid }, y: { beginAtZero: true, grid: grid, ticks: { precision: 0 } }, y1: { beginAtZero: true, position: 'right', grid: noGrid, ticks: { callback: inr } } },
          plugins: { tooltip: { callbacks: { label: function (c) { return c.dataset.yAxisID === 'y1' ? 'Spend: ' + inrFull(c.raw) : 'Leads: ' + c.raw; } } } } }
      });
    }
    el = document.getElementById('chCategories');
    if (el) {
      if (!sum(d.categories.data)) empty(el); else new Chart(el, {
        type: 'bar',
        data: { labels: d.categories.labels, datasets: [{ label: 'Sales (taxable)', data: d.categories.data, backgroundColor: PALETTE, borderRadius: 6, maxBarThickness: 22 }] },
        options: { indexAxis: 'y', plugins: { legend: { display: false }, tooltip: { callbacks: { label: function (c) { return inrFull(c.raw); } } } }, scales: { x: { beginAtZero: true, grid: grid, ticks: { callback: inr } }, y: { grid: noGrid } } }
      });
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    var sel = document.getElementById('rangeSelect');
    if (sel) sel.addEventListener('change', function () {
      var custom = document.getElementById('customRange');
      if (sel.value === 'custom') { custom.hidden = false; return; }
      sel.form.submit();
    });
    if (!window.Chart) return;
    setup();
    var qs = window.location.search || '';
    App.request(App.route('dashboard/data', qs.replace(/^\?/, ''))).then(function (d) { if (d && d.ok) render(d); });
  });
})();
