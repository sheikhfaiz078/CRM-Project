<?php $flow = OrderService::FLOW; $cur = array_search($o['status'], $flow, true); ?>
<form method="post" action="<?= e(url('orders/status')) ?>" data-ajax>
  <?= csrf_field() ?><input type="hidden" name="id" value="<?= (int)$o['id'] ?>">
  <div class="modal-header"><div><h5 class="modal-title">Update order progress</h5><small class="text-body-secondary"><?= e($o['order_number']) ?> · now <?= e(lists('order_status')[$o['status']]) ?></small></div><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <label class="form-label">Move to</label>
    <select name="status" class="form-select mb-3" required>
      <?php foreach ($flow as $i => $s): if ($s === $o['status']) continue; ?>
        <option value="<?= e($s) ?>"<?= $i === $cur + 1 ? ' selected' : '' ?>><?= $i < $cur ? '↩ ' : '' ?><?= e(lists('order_status')[$s]) ?></option>
      <?php endforeach; ?>
    </select>
    <label class="form-label">Note <span class="text-body-secondary">(required when moving backwards)</span></label>
    <input name="note" class="form-control mb-3" maxlength="255" placeholder="e.g. Dispatched via VRL Logistics, LR 12345">
    <?php if (!in_array($o['stock_state'], ['deducted', 'returned'], true)): ?>
      <div class="alert alert-soft small mb-2"><i class="fa-solid fa-boxes-stacked"></i> Moving to <strong>Dispatched</strong> or later deducts the ordered quantities from stock.</div>
      <?php if ($canNegative): ?><div class="form-check"><input class="form-check-input" type="checkbox" name="force_negative" value="1" id="osNeg"><label class="form-check-label small" for="osNeg">Authorise dispatch even if stock goes negative</label></div><?php endif; ?>
    <?php endif; ?>
    <?php if ((float)$o['balance_due'] > 0): ?><p class="small text-body-secondary mt-2 mb-0">Orders with a balance (<?= e(inr($o['balance_due'])) ?>) cannot be closed.</p><?php endif; ?>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button type="submit" class="btn btn-primary">Update</button></div>
</form>
