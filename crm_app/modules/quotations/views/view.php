<?php
$id = (int)$q['id'];
$s = $q['status'];
$shareUrl = $q['share_token'] ? absolute_url('share/quote', ['t' => $q['share_token']]) : null;
$intra = $q['supply_type'] === 'intra';
$expired = $q['valid_until'] < today();
?>
<div class="page-head">
  <div>
    <div class="crumbs"><a href="<?= e(url('quotations')) ?>">Quotations</a><i class="fa-solid fa-chevron-right"></i><?= e($q['quote_number']) ?></div>
    <h1 class="page-title"><?= e($q['quote_number']) ?> <?= badge('quote_status', $s) ?></h1>
    <p class="page-sub"><?= e($q['bill_name']) ?><?= $q['bill_company'] ? ' · ' . e($q['bill_company']) : '' ?> · <?= e(fdate($q['quote_date'])) ?> · valid until <span class="<?= $expired && !in_array($s, ['converted', 'rejected'], true) ? 'text-danger fw-600' : '' ?>"><?= e(fdate($q['valid_until'])) ?></span></p>
  </div>
  <div class="page-actions">
    <a href="<?= e(url('quotations/pdf', ['id' => $id])) ?>" target="_blank" class="btn btn-light"><i class="fa-regular fa-file-pdf"></i> PDF / Print</a>
    <?php if (Auth::can('whatsapp.use') && $q['bill_phone']): ?><button class="btn btn-whatsapp" data-modal="<?= e(url('whatsapp/compose', array_filter(['quotation_id' => $id, 'lead_id' => $q['lead_id'], 'customer_id' => $q['lead_id'] ? null : $q['customer_id'], 'category' => 'quotation']))) ?>"><i class="fa-brands fa-whatsapp"></i> Share</button><?php endif; ?>
    <?php if ($editable && Auth::can('quotations.edit')): ?><a href="<?= e(url('quotations/edit', ['id' => $id])) ?>" class="btn btn-light"><i class="fa-solid fa-pen"></i> Edit</a><?php endif; ?>
    <?php if ($s === 'approved' && Auth::can('orders.create')): ?><button class="btn btn-success" data-modal="<?= e(url('quotations/convert-form', ['id' => $id])) ?>"><i class="fa-solid fa-box"></i> Convert to order</button><?php endif; ?>
    <div class="dropdown">
      <button class="btn btn-light" data-bs-toggle="dropdown" type="button" aria-label="More"><i class="fa-solid fa-ellipsis"></i></button>
      <ul class="dropdown-menu dropdown-menu-end">
        <?php if (Auth::can('quotations.edit')): ?>
          <?php if (in_array($s, ['draft', 'negotiation', 'rejected', 'expired'], true)): ?><li><a class="dropdown-item" href="#" data-post="<?= e(url('quotations/status')) ?>" data-params='<?= e(json_encode(['id' => $id, 'action' => 'send'])) ?>'><i class="fa-solid fa-paper-plane"></i> Mark as sent</a></li><?php endif; ?>
          <?php if (in_array($s, ['sent', 'viewed'], true)): ?><li><a class="dropdown-item" href="#" data-post="<?= e(url('quotations/status')) ?>" data-params='<?= e(json_encode(['id' => $id, 'action' => 'negotiation'])) ?>'><i class="fa-solid fa-comments-dollar"></i> Under negotiation</a></li><?php endif; ?>
          <?php if (in_array($s, ['draft', 'sent', 'viewed', 'negotiation'], true) && !Auth::can('quotations.approve')): ?><li><a class="dropdown-item" href="#" data-post="<?= e(url('quotations/status')) ?>" data-params='<?= e(json_encode(['id' => $id, 'action' => 'request_approval'])) ?>' data-prompt="Note for the approver (e.g. customer accepted, discount reason)" data-prompt-name="reason" data-prompt-optional data-confirm-title="Request approval"><i class="fa-solid fa-stamp"></i> Customer accepted – request approval</a></li><?php endif; ?>
          <li><a class="dropdown-item" href="#" data-modal="<?= e(url('quotations/email-form', ['id' => $id])) ?>"><i class="fa-regular fa-envelope"></i> E-mail to customer</a></li>
        <?php endif; ?>
        <?php if (Auth::can('quotations.create')): ?><li><a class="dropdown-item" href="#" data-post="<?= e(url('quotations/duplicate')) ?>" data-params='<?= e(json_encode(['id' => $id])) ?>' data-confirm="Create a new editable revision of this quotation?"><i class="fa-regular fa-copy"></i> Revise / duplicate</a></li><?php endif; ?>
        <?php if (Auth::can('quotations.edit') && in_array($s, ['draft', 'sent', 'viewed', 'negotiation', 'pending_approval', 'approved'], true)): ?><li><a class="dropdown-item text-danger" href="#" data-post="<?= e(url('quotations/status')) ?>" data-params='<?= e(json_encode(['id' => $id, 'action' => 'reject'])) ?>' data-prompt="Why was it rejected?" data-prompt-name="reason" data-confirm-title="Mark as rejected" data-danger><i class="fa-solid fa-ban"></i> Mark rejected</a></li><?php endif; ?>
        <?php if (Auth::can('quotations.edit') && in_array($s, ['rejected', 'expired', 'pending_approval', 'approved'], true)): ?><li><a class="dropdown-item" href="#" data-post="<?= e(url('quotations/status')) ?>" data-params='<?= e(json_encode(['id' => $id, 'action' => 'reopen'])) ?>' data-confirm="Move this quotation back to Draft? Any approval is cleared."><i class="fa-solid fa-rotate-left"></i> Back to draft</a></li><?php endif; ?>
        <?php if ($s === 'draft' && Auth::can('quotations.delete')): ?><li><hr class="dropdown-divider"></li><li><a class="dropdown-item text-danger" href="#" data-post="<?= e(url('quotations/delete')) ?>" data-params='<?= e(json_encode(['id' => $id])) ?>' data-confirm="Delete this draft?" data-danger><i class="fa-solid fa-trash"></i> Delete draft</a></li><?php endif; ?>
      </ul>
    </div>
  </div>
</div>

<?php if ($s === 'pending_approval' && Auth::can('quotations.approve')): ?>
<div class="alert alert-warning d-flex flex-wrap justify-content-between align-items-center gap-3">
  <span><i class="fa-solid fa-stamp me-1"></i> <strong>Waiting for your approval.</strong> Approved quotations can be converted into orders.</span>
  <span class="d-flex gap-2">
    <button class="btn btn-sm btn-success" data-post="<?= e(url('quotations/status')) ?>" data-params='<?= e(json_encode(['id' => $id, 'action' => 'approve'])) ?>' data-confirm="Approve <?= e($q['quote_number']) ?> for <?= e(inr($q['grand_total'])) ?>?"><i class="fa-solid fa-check"></i> Approve</button>
    <button class="btn btn-sm btn-outline-danger" data-post="<?= e(url('quotations/status')) ?>" data-params='<?= e(json_encode(['id' => $id, 'action' => 'reject'])) ?>' data-prompt="Reason" data-prompt-name="reason" data-danger>Reject</button>
  </span>
</div>
<?php elseif (in_array($s, ['draft', 'sent', 'viewed', 'negotiation'], true) && Auth::can('quotations.approve')): ?>
<div class="alert alert-soft d-flex flex-wrap justify-content-between align-items-center gap-3">
  <span><i class="fa-solid fa-circle-info me-1"></i> When the customer accepts, approve the quotation to allow conversion into an order.</span>
  <button class="btn btn-sm btn-success" data-post="<?= e(url('quotations/status')) ?>" data-params='<?= e(json_encode(['id' => $id, 'action' => 'approve'])) ?>' data-confirm="Approve <?= e($q['quote_number']) ?> for <?= e(inr($q['grand_total'])) ?>?"><i class="fa-solid fa-check"></i> Approve</button>
</div>
<?php endif; ?>
<?php if ($order): ?><div class="alert alert-success"><i class="fa-solid fa-box me-1"></i> Converted to order <a href="<?= e(url('orders/view', ['id' => $order['id']])) ?>" class="fw-600"><?= e($order['order_number']) ?></a> (<?= e(lists('order_status')[$order['status']]) ?>).</div><?php endif; ?>
<?php if ($s === 'rejected' && $q['rejected_reason']): ?><div class="alert alert-danger"><strong>Rejected:</strong> <?= e($q['rejected_reason']) ?></div><?php endif; ?>

<div class="row g-4">
  <div class="col-xl-8">
    <div class="card">
      <div class="card-header"><h6>Items</h6><span class="sub"><?= $intra ? 'Intra-state supply · CGST + SGST' : 'Inter-state supply · IGST' ?> · Place of supply: <?= e(state_name($q['place_of_supply'])) ?> (<?= e($q['place_of_supply']) ?>)</span></div>
      <div class="table-responsive">
        <table class="table table-stack align-middle">
          <thead><tr><th>#</th><th>Item</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Discount</th><th class="num">Taxable</th><th class="num">GST</th><th class="num">Total</th></tr></thead>
          <tbody>
          <?php $n = 0; foreach ($items as $it): $n++; ?>
            <tr class="<?= $it['item_type'] === 'optional' ? 'text-body-secondary' : '' ?>">
              <td data-label="#"><?= $n ?></td>
              <td data-label="Item"><strong><?= e($it['name']) ?></strong> <?= $it['item_type'] !== 'product' ? '<span class="badge-soft ' . ($it['item_type'] === 'optional' ? 'tone-muted' : 'tone-info') . '">' . e(ucfirst($it['item_type'])) . '</span>' : '' ?><span class="cell-sub"><?= e(trim(($it['sku'] ? $it['sku'] . ' · ' : '') . ($it['hsn_code'] ? 'HSN ' . $it['hsn_code'] : ''), ' ·')) ?></span></td>
              <td data-label="Qty" class="num"><?= e(qty_fmt($it['qty'])) ?> <?= e($it['unit']) ?></td>
              <td data-label="Rate" class="num"><?= e(inr($it['unit_price'])) ?></td>
              <td data-label="Discount" class="num"><?= (float)$it['discount_amount'] ? e(inr($it['discount_amount'])) : '—' ?></td>
              <td data-label="Taxable" class="num"><?= e(inr($it['taxable_amount'])) ?></td>
              <td data-label="GST" class="num"><?= e(rtrim(rtrim(number_format((float)$it['gst_rate'], 2), '0'), '.')) ?>%</td>
              <td data-label="Total" class="num fw-600 text-ink"><?= e(inr($it['line_total'])) ?></td>
            </tr>
          <?php endforeach; ?>
          </tbody>
        </table>
      </div>
      <div class="card-body border-top">
        <div class="row g-4">
          <div class="col-md-6 small">
            <?php if ($q['payment_terms']): ?><p class="mb-2"><strong class="text-ink">Payment terms:</strong> <?= nl2br_e($q['payment_terms']) ?></p><?php endif; ?>
            <?php if ($q['delivery_terms']): ?><p class="mb-2"><strong class="text-ink">Delivery:</strong> <?= nl2br_e($q['delivery_terms']) ?></p><?php endif; ?>
            <?php if ($q['internal_notes']): ?><div class="alert alert-soft small mt-3 mb-0"><strong>Internal note:</strong> <?= nl2br_e($q['internal_notes']) ?></div><?php endif; ?>
          </div>
          <div class="col-md-6">
            <div class="totals-box">
              <div class="t-row"><span>Subtotal</span><span><?= e(inr($q['subtotal'])) ?></span></div>
              <?php if ((float)$q['discount_total']): ?><div class="t-row"><span>Discount</span><span>− <?= e(inr($q['discount_total'])) ?></span></div><?php endif; ?>
              <?php if ((float)$q['charges_total']): ?><div class="t-row"><span>Additional charges</span><span><?= e(inr($q['charges_total'])) ?></span></div><?php endif; ?>
              <div class="t-row"><span>Taxable amount</span><span><?= e(inr($q['taxable_amount'])) ?></span></div>
              <?php if ($intra): ?><div class="t-row"><span>CGST</span><span><?= e(inr($q['cgst_amount'])) ?></span></div><div class="t-row"><span>SGST</span><span><?= e(inr($q['sgst_amount'])) ?></span></div>
              <?php else: ?><div class="t-row"><span>IGST</span><span><?= e(inr($q['igst_amount'])) ?></span></div><?php endif; ?>
              <?php if ((float)$q['round_off']): ?><div class="t-row"><span>Round off</span><span><?= e(inr($q['round_off'])) ?></span></div><?php endif; ?>
              <div class="t-row t-grand"><span>Grand total</span><span><?= e(inr($q['grand_total'])) ?></span></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
  <div class="col-xl-4">
    <div class="card mb-4">
      <div class="card-header"><h6>Customer</h6></div>
      <div class="card-body small">
        <strong class="text-ink d-block"><?= e($q['bill_name']) ?></strong>
        <?= $q['bill_company'] ? e($q['bill_company']) . '<br>' : '' ?><?= nl2br_e($q['bill_address']) ?><br>
        <?= $q['bill_gstin'] ? 'GSTIN ' . e($q['bill_gstin']) . '<br>' : '' ?><?= e($q['bill_phone'] ?? '') ?> <?= e($q['bill_email'] ?? '') ?>
        <div class="mt-2">
          <?php if ($q['customer_id']): ?><a href="<?= e(url('customers/view', ['id' => $q['customer_id']])) ?>">Customer profile →</a><?php endif; ?>
          <?php if ($q['lead_id']): ?> <a href="<?= e(url('leads/view', ['id' => $q['lead_id']])) ?>" class="ms-2">Lead →</a><?php endif; ?>
        </div>
      </div>
    </div>
    <div class="card mb-4">
      <div class="card-header"><h6>Tracking</h6></div>
      <div class="card-body">
        <dl class="dl-grid">
          <div><dt>Owner</dt><dd><?= e($meta['owner'] ?? '—') ?></dd></div>
          <div><dt>Created by</dt><dd><?= e($meta['creator'] ?? '—') ?></dd></div>
          <div><dt>Sent</dt><dd><?= e($q['sent_at'] ? fdatetime($q['sent_at']) : 'Not yet') ?></dd></div>
          <div><dt>Customer views</dt><dd><?= (int)$q['view_count'] ?><?= $q['last_viewed_at'] ? ' · last ' . e(time_ago($q['last_viewed_at'])) : '' ?></dd></div>
          <div><dt>Approved</dt><dd><?= $q['approved_at'] ? e(fdatetime($q['approved_at'])) . ' by ' . e($meta['approver']) : '—' ?></dd></div>
        </dl>
        <?php if ($shareUrl): ?>
        <hr class="hr-soft">
        <label class="form-label">Customer link (tracks views)</label>
        <div class="input-group input-group-sm"><input class="form-control" value="<?= e($shareUrl) ?>" readonly aria-label="Share link"><button class="btn btn-light" type="button" data-copy="<?= e($shareUrl) ?>"><i class="fa-regular fa-copy"></i></button></div>
        <?php else: ?><p class="small text-body-secondary mb-0 mt-2">Mark as sent to create a trackable customer link.</p><?php endif; ?>
      </div>
    </div>
    <div class="card">
      <div class="card-header"><h6>History</h6></div>
      <div class="card-body">
        <?php if (!$history): ?><p class="small text-body-secondary mb-0">No history yet.</p><?php else: ?>
        <ul class="timeline"><?php foreach ($history as $h): ?><li><span class="tl-icon"><i class="fa-solid fa-file-invoice"></i></span><div class="tl-body small"><?= e($h['description']) ?></div><div class="tl-meta"><?= e($h['user_name'] ?? 'System') ?> · <?= e(fdatetime($h['created_at'])) ?></div></li><?php endforeach; ?></ul>
        <?php endif; ?>
      </div>
    </div>
  </div>
</div>
