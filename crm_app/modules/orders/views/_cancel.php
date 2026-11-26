<form method="post" action="<?= e(url('orders/cancel')) ?>" data-ajax data-confirm="Cancel <?= e($o['order_number']) ?>? This cannot be undone." data-danger>
  <?= csrf_field() ?><input type="hidden" name="id" value="<?= (int)$o['id'] ?>">
  <div class="modal-header"><h5 class="modal-title">Cancel order <?= e($o['order_number']) ?></h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div>
  <div class="modal-body">
    <?php if ((float)$o['amount_paid'] > 0): ?><div class="alert alert-warning small"><?= e(inr($o['amount_paid'])) ?> has been received. Record a refund in Payments first; the order cannot be cancelled while money is held.</div><?php endif; ?>
    <label class="form-label">Reason <span class="req">*</span></label>
    <textarea name="reason" class="form-control mb-3" rows="2" maxlength="255" required></textarea>
    <?php if ($o['stock_state'] === 'reserved'): ?><p class="small mb-0"><i class="fa-solid fa-boxes-stacked text-accent"></i> The stock reservation will be released automatically.</p>
    <?php elseif ($o['stock_state'] === 'deducted'): ?>
      <div class="form-check"><input class="form-check-input" type="checkbox" name="return_stock" value="1" id="ocRet"<?= Auth::can('inventory.adjust') ? '' : ' disabled' ?>><label class="form-check-label" for="ocRet">Goods are back in the warehouse – return the dispatched quantities to stock<?= Auth::can('inventory.adjust') ? '' : ' (needs “Adjust stock” permission)' ?></label></div>
    <?php endif; ?>
  </div>
  <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Keep order</button><button type="submit" class="btn btn-danger">Cancel order</button></div>
</form>
