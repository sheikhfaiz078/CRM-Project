<?php
$isNew = empty($q['id']);
$v = fn($k, $d = '') => $q[$k] ?? $d;
$gstOpts = ['0' => '0%', '0.25' => '0.25%', '3' => '3%', '5' => '5%', '12' => '12%', '18' => '18%', '28' => '28%'];
$rows = $items ?: [];
?>
<div class="page-head">
  <div>
    <div class="crumbs"><a href="<?= e(url('quotations')) ?>">Quotations</a><i class="fa-solid fa-chevron-right"></i><?= $isNew ? 'New' : e($q['quote_number']) ?></div>
    <h1 class="page-title"><?= $isNew ? 'New quotation' : 'Edit ' . e($q['quote_number']) ?></h1>
    <p class="page-sub">Prices are exclusive of GST. Totals are recalculated and validated by the server.</p>
  </div>
</div>

<form method="post" action="<?= e(url('quotations/save')) ?>" data-ajax id="qbForm" novalidate data-calc-url="<?= e(url('quotations/calc')) ?>" data-company-state="<?= e($companyState) ?>" data-round="<?= $roundOff ? '1' : '0' ?>" data-charge-gst="<?= e($chargeGst) ?>">
  <?= csrf_field() ?>
  <?php if (!$isNew): ?><input type="hidden" name="id" value="<?= (int)$q['id'] ?>"><?php endif; ?>
  <input type="hidden" name="then" value="" id="qbThen">
  <div class="row g-4">
    <div class="col-xxl-9 col-xl-8">
      <div class="card mb-4">
        <div class="form-section">
          <div class="form-section-title"><i class="fa-solid fa-user"></i> Customer</div>
          <div class="row g-3">
            <div class="col-md-6" id="target">
              <label class="form-label">Quotation for <span class="req">*</span></label>
              <?php if ($target): ?>
                <input type="hidden" name="<?= $target['type'] === 'lead' ? 'lead_id' : 'customer_id' ?>" value="<?= (int)$target['id'] ?>">
                <?php if ($target['type'] === 'customer' && !empty($q['lead_id'])): ?><input type="hidden" name="lead_id" value="<?= (int)$q['lead_id'] ?>"><?php endif; ?>
                <div class="form-control bg-light"><i class="fa-solid <?= $target['type'] === 'lead' ? 'fa-user-plus' : 'fa-building-user' ?> text-accent me-2"></i><?= e($target['label']) ?></div>
              <?php else: ?>
                <div class="d-flex gap-2">
                  <select class="form-select w-auto" id="targetType" aria-label="Customer or lead"><option value="customer">Customer</option><option value="lead">Lead</option></select>
                  <div class="flex-grow-1" id="targetPick"><select name="customer_id" id="targetSelect" data-remote="<?= e(url('customers/lookup')) ?>" placeholder="Search by name, mobile or ID"></select></div>
                </div>
              <?php endif; ?>
            </div>
            <div class="col-md-6"><label class="form-label">Subject / project</label><input name="subject" class="form-control" value="<?= e($v('subject')) ?>" maxlength="200" placeholder="e.g. Complete commercial gym setup – 3,000 sq ft"></div>
            <div class="col-md-6"><label class="form-label">Bill to name <span class="req">*</span></label><input name="bill_name" class="form-control" value="<?= e($v('bill_name')) ?>" required maxlength="150"></div>
            <div class="col-md-6"><label class="form-label">Company</label><input name="bill_company" class="form-control" value="<?= e($v('bill_company')) ?>" maxlength="150"></div>
            <div class="col-md-4"><label class="form-label">Phone</label><input name="bill_phone" class="form-control" value="<?= e($v('bill_phone')) ?>" maxlength="20"></div>
            <div class="col-md-4"><label class="form-label">Email</label><input name="bill_email" type="email" class="form-control" value="<?= e($v('bill_email')) ?>" maxlength="150"></div>
            <div class="col-md-4"><label class="form-label">GSTIN</label><input name="bill_gstin" class="form-control text-uppercase" value="<?= e($v('bill_gstin')) ?>" maxlength="15"></div>
            <div class="col-md-8"><label class="form-label">Billing address</label><textarea name="bill_address" class="form-control" rows="2" maxlength="1000"><?= e($v('bill_address')) ?></textarea></div>
            <div class="col-md-4"><label class="form-label">Billing state</label><select name="bill_state_code" class="form-select"><?= options(state_options(), $v('bill_state_code'), 'Select') ?></select></div>
            <div class="col-md-8"><label class="form-label">Delivery / site address</label><textarea name="ship_address" class="form-control" rows="2" maxlength="1000" placeholder="Leave empty if same as billing"><?= e($v('ship_address')) ?></textarea></div>
            <div class="col-md-4"><label class="form-label">Place of supply <span class="req">*</span></label><select name="place_of_supply" class="form-select" id="qbPos"><?= options(state_options(), str_pad((string)$v('place_of_supply'), 2, '0', STR_PAD_LEFT)) ?></select><div class="form-text" id="qbSupplyHint"></div></div>
          </div>
        </div>
      </div>

      <div class="card mb-4">
        <div class="card-header">
          <div><h6>Items</h6><span class="sub">Search equipment from the catalogue or type a custom line</span></div>
          <?php if (Auth::can('products.view_cost')): ?>
          <div class="d-flex align-items-center gap-2"><label class="small text-body-secondary mb-0" for="priceTier">Price list</label><select id="priceTier" class="form-select form-select-sm w-auto"><option value="price">Retail</option><option value="dealer_price">Dealer</option><option value="wholesale_price">Wholesale</option></select></div>
          <?php endif; ?>
        </div>
        <div class="table-responsive">
          <table class="table qb-table mb-0" id="qbTable">
            <thead><tr><th class="qb-type">Type</th><th>Item</th><th class="qb-num num">Qty</th><th class="qb-num num">Unit price</th><th class="qb-num">Discount</th><th class="qb-num">GST</th><th class="num">Amount</th><th></th></tr></thead>
            <tbody id="qbRows"></tbody>
          </table>
        </div>
        <div class="card-footer d-flex flex-wrap gap-2">
          <button type="button" class="btn btn-sm btn-light" data-add="product"><i class="fa-solid fa-plus"></i> Product</button>
          <button type="button" class="btn btn-sm btn-light" data-add="charge" data-name="Installation charges"><i class="fa-solid fa-screwdriver-wrench"></i> Installation</button>
          <button type="button" class="btn btn-sm btn-light" data-add="charge" data-name="Transportation charges"><i class="fa-solid fa-truck"></i> Transport</button>
          <button type="button" class="btn btn-sm btn-light" data-add="charge" data-name=""><i class="fa-solid fa-receipt"></i> Custom charge</button>
          <button type="button" class="btn btn-sm btn-light" data-add="optional"><i class="fa-regular fa-square-plus"></i> Optional item</button>
        </div>
        <div class="px-4 pb-3" id="itemsError"><input type="hidden" name="items" disabled><?php /* anchor for the "items" error only; disabled so it is never posted (a plain "items" field would overwrite the items[...] lines) */ ?></div>
      </div>

      <div class="card">
        <div class="form-section">
          <div class="form-section-title"><i class="fa-solid fa-file-signature"></i> Terms</div>
          <div class="row g-3">
            <div class="col-12"><label class="form-label">Terms &amp; conditions</label><textarea name="terms" class="form-control" rows="5" maxlength="8000"><?= e($v('terms')) ?></textarea></div>
            <div class="col-md-6"><label class="form-label">Payment terms</label><textarea name="payment_terms" class="form-control" rows="2" maxlength="2000"><?= e($v('payment_terms')) ?></textarea></div>
            <div class="col-md-6"><label class="form-label">Delivery terms</label><textarea name="delivery_terms" class="form-control" rows="2" maxlength="2000"><?= e($v('delivery_terms')) ?></textarea></div>
            <div class="col-md-6"><label class="form-label">Note to customer</label><textarea name="customer_notes" class="form-control" rows="2" maxlength="4000"><?= e($v('customer_notes')) ?></textarea></div>
            <div class="col-md-6"><label class="form-label">Internal note <span class="text-body-secondary">(not printed)</span></label><textarea name="internal_notes" class="form-control" rows="2" maxlength="4000"><?= e($v('internal_notes')) ?></textarea></div>
          </div>
        </div>
      </div>
    </div>

    <div class="col-xxl-3 col-xl-4">
      <div class="sticky-side">
        <div class="card mb-3"><div class="card-body">
          <div class="row g-3">
            <div class="col-6"><label class="form-label">Date</label><input type="date" name="quote_date" class="form-control" value="<?= e($v('quote_date')) ?>"></div>
            <div class="col-6"><label class="form-label">Valid until</label><input type="date" name="valid_until" class="form-control" value="<?= e($v('valid_until')) ?>"></div>
            <?php if (Auth::can('leads.assign')): ?><div class="col-12"><label class="form-label">Sales owner</label><select name="assigned_to" class="form-select"><?= options($users, $v('assigned_to')) ?></select></div><?php endif; ?>
            <div class="col-12">
              <label class="form-label">Overall discount</label>
              <div class="input-group">
                <select name="overall_discount_type" class="form-select" style="max-width:96px" data-recalc><option value="amount"<?= selected('amount', $v('overall_discount_type')) ?>>₹</option><option value="percent"<?= selected('percent', $v('overall_discount_type')) ?>>%</option></select>
                <input name="overall_discount_value" class="form-control" value="<?= e((float)$v('overall_discount_value', 0) ?: '') ?>" inputmode="decimal" placeholder="0" data-recalc>
              </div>
              <div class="form-text">Spread across product lines before GST.</div>
            </div>
          </div>
        </div></div>
        <div class="totals-box mb-3" id="qbTotals" aria-live="polite">
          <div class="t-row"><span>Subtotal</span><span data-t="subtotal">₹ 0.00</span></div>
          <div class="t-row"><span>Discount</span><span data-t="discount_total">₹ 0.00</span></div>
          <div class="t-row"><span>Additional charges</span><span data-t="charges_total">₹ 0.00</span></div>
          <div class="t-row"><span>Taxable amount</span><span data-t="taxable_amount">₹ 0.00</span></div>
          <div class="t-row" data-intra><span>CGST</span><span data-t="cgst_amount">₹ 0.00</span></div>
          <div class="t-row" data-intra><span>SGST</span><span data-t="sgst_amount">₹ 0.00</span></div>
          <div class="t-row" data-inter hidden><span>IGST</span><span data-t="igst_amount">₹ 0.00</span></div>
          <div class="t-row"><span>Round off</span><span data-t="round_off">₹ 0.00</span></div>
          <div class="t-row t-grand"><span>Grand total</span><span data-t="grand_total">₹ 0.00</span></div>
          <div class="small text-body-secondary mt-2" id="qbVerified"><i class="fa-solid fa-circle-notch fa-spin"></i> Checking with server…</div>
        </div>
        <div class="d-grid gap-2">
          <button type="submit" class="btn btn-primary" onclick="document.getElementById('qbThen').value=''"><i class="fa-solid fa-floppy-disk"></i> Save quotation</button>
          <?php if (Auth::can('quotations.edit')): ?><button type="submit" class="btn btn-accent" onclick="document.getElementById('qbThen').value='send'"><i class="fa-solid fa-paper-plane"></i> Save &amp; mark sent</button><?php endif; ?>
          <a href="<?= e($isNew ? url('quotations') : url('quotations/view', ['id' => $q['id']])) ?>" class="btn btn-light">Cancel</a>
        </div>
      </div>
    </div>
  </div>
</form>

<template id="qbRowTpl">
  <tr class="qb-row">
    <td><select class="form-select" data-f="item_type"><option value="product">Product</option><option value="charge">Charge</option><option value="optional">Optional</option></select></td>
    <td class="qb-name">
      <div data-picker class="mb-1"><select data-f="picker" placeholder="Search catalogue…"></select></div>
      <input class="form-control mb-1" data-f="name" placeholder="Item name" maxlength="255">
      <textarea class="form-control form-control-sm" data-f="description" rows="1" placeholder="Description (optional)" maxlength="4000"></textarea>
      <div class="d-flex gap-1 mt-1"><input class="form-control form-control-sm" data-f="sku" placeholder="SKU" maxlength="60"><input class="form-control form-control-sm" data-f="hsn_code" placeholder="HSN/SAC" maxlength="12"><input class="form-control form-control-sm" data-f="unit" value="Nos" maxlength="20" style="max-width:72px" aria-label="Unit"></div>
      <input type="hidden" data-f="product_id"><small class="text-body-secondary" data-stock></small>
      <small class="d-block text-body-secondary" data-price-note></small>
      <small class="d-block text-danger fw-semibold" data-price-warn role="status"></small>
    </td>
    <td class="qb-num"><input class="form-control text-end" data-f="qty" value="1" inputmode="decimal"></td>
    <td class="qb-num"><input class="form-control text-end" data-f="unit_price" value="0" inputmode="decimal"></td>
    <td class="qb-num"><div class="input-group input-group-sm"><input class="form-control text-end" data-f="discount_value" value="0" inputmode="decimal"><select class="form-select" data-f="discount_type" style="max-width:52px"><option value="percent">%</option><option value="amount">₹</option></select></div></td>
    <td class="qb-num"><select class="form-select" data-f="gst_rate"><?php foreach ($gstOpts as $k => $l): ?><option value="<?= $k ?>"<?= $k === '18' ? ' selected' : '' ?>><?= $l ?></option><?php endforeach; ?></select></td>
    <td class="num"><strong class="text-ink tnum" data-line-total>₹ 0.00</strong><small class="d-block text-body-secondary tnum" data-line-tax></small></td>
    <td><button type="button" class="icon-btn danger" data-remove title="Remove line"><i class="fa-solid fa-xmark"></i></button></td>
  </tr>
</template>
<script>window.__qbItems = <?= json_encode(array_map(fn($i) => array_intersect_key($i, array_flip(['item_type', 'product_id', 'name', 'description', 'sku', 'hsn_code', 'unit', 'qty', 'unit_price', 'discount_type', 'discount_value', 'gst_rate'])), $rows), JSON_HEX_TAG | JSON_HEX_AMP) ?>;
window.__qbLookup = { price: <?= json_encode(url('quotations/price')) ?>, products: <?= json_encode(url('products/lookup')) ?>, leads: <?= json_encode(url('leads/lookup')) ?>, customers: <?= json_encode(url('customers/lookup')) ?> };</script>
