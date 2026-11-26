/* Kanban pipeline: drag cards between stages. Stage rules (lost reason, conversion) are enforced server-side. */
(function () {
  'use strict';
  var board = document.getElementById('kanban');
  if (!board || !window.Sortable || board.dataset.canMove !== '1') return;
  var moveUrl = board.dataset.moveUrl;

  var fmt = function (v) {
    v = Number(v) || 0;
    if (v >= 1e7) return '₹ ' + (v / 1e7).toFixed(2).replace(/\.?0+$/, '') + ' Cr';
    if (v >= 1e5) return '₹ ' + (v / 1e5).toFixed(2).replace(/\.?0+$/, '') + ' L';
    return '₹ ' + Math.round(v).toLocaleString('en-IN');
  };
  function adjust(list, deltaCount, deltaValue) {
    var col = list.closest('.kanban-col');
    var c = col.querySelector('[data-count]');
    var v = col.querySelector('[data-value]');
    var n = (parseInt(c.textContent.replace(/,/g, ''), 10) || 0) + deltaCount;
    c.textContent = n.toLocaleString('en-IN');
    var raw = (parseFloat(v.dataset.raw) || 0) + deltaValue;
    v.dataset.raw = raw; v.textContent = fmt(raw);
    var empty = list.querySelector('.kanban-empty');
    if (empty && list.querySelector('.kanban-card')) empty.remove();
  }

  board.querySelectorAll('.kanban-list').forEach(function (list) {
    new Sortable(list, {
      group: 'pipeline', animation: 160, ghostClass: 'sortable-ghost', chosenClass: 'sortable-chosen',
      draggable: '.kanban-card', filter: 'a', preventOnFilter: false, delay: 120, delayOnTouchOnly: true,
      onEnd: function (evt) {
        if (evt.from === evt.to) return;
        var card = evt.item, from = evt.from, to = evt.to, oldIndex = evt.oldIndex;
        var value = parseFloat(card.dataset.value) || 0;
        var revert = function () {
          from.insertBefore(card, from.children[oldIndex] || null);
        };
        App.request(moveUrl, { id: card.dataset.id, status_id: to.dataset.status }).then(function (j) {
          if (j && j.ok) {
            adjust(from, -1, -value); adjust(to, 1, value);
            App.toast(j.message, 'success');
          } else if (j && j.needs_input) {
            revert();
            App.toast(j.message, 'info');
            App.modal(j.modal);
          } else {
            revert();
            App.toast((j && j.message) || 'Could not move the lead.', 'error');
          }
        }, revert);
      }
    });
  });
})();
