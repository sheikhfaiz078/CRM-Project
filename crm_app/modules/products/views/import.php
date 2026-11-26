<div class="page-head">
  <div><div class="crumbs"><a href="<?= e(url('products')) ?>">Products</a><i class="fa-solid fa-chevron-right"></i>Import</div>
  <h1 class="page-title">Import products</h1><p class="page-sub">Upload your price list as Excel (.xlsx) or CSV. Categories and subcategories are created automatically.</p></div>
  <div class="page-actions"><a class="btn btn-light" href="<?= e(url('products/template', ['format' => 'xlsx'])) ?>"><i class="fa-regular fa-file-excel"></i> Excel template</a><a class="btn btn-light" href="<?= e(url('products/template', ['format' => 'csv'])) ?>"><i class="fa-solid fa-file-csv"></i> CSV template</a></div>
</div>
<div class="row g-4">
  <div class="col-lg-7">
    <form class="card" method="post" action="<?= e(url('products/import')) ?>" enctype="multipart/form-data" data-ajax>
      <?= csrf_field() ?>
      <div class="card-body">
        <div class="mb-3"><label class="form-label">File <span class="req">*</span></label><input type="file" name="file" class="form-control" accept=".csv,.xlsx" required></div>
        <div class="mb-3"><label class="form-label">When a SKU already exists</label>
          <div class="form-check"><input class="form-check-input" type="radio" name="existing" value="skip" id="exSkip" checked><label class="form-check-label" for="exSkip">Skip the row</label></div>
          <div class="form-check"><input class="form-check-input" type="radio" name="existing" value="update" id="exUpd"><label class="form-check-label" for="exUpd">Update the product (prices, details, images)</label></div>
          <?php if (Auth::can('inventory.adjust')): ?>
          <div class="form-check form-switch ms-4 mt-1"><input class="form-check-input" type="checkbox" name="set_stock" value="1" id="setStock"><label class="form-check-label" for="setStock">Also set stock to the “Opening Stock” value</label></div>
          <div class="form-text ms-4">Only for products that already exist, in the warehouse below. The difference is saved as a stock adjustment, so the stock history stays correct.</div>
          <?php endif; ?>
        </div>
        <div class="mb-3"><label class="form-label">Warehouse for “Opening Stock” column</label><select name="warehouse_id" class="form-select"><?= options($warehouses) ?></select></div>
        <div class="form-check form-switch"><input class="form-check-input" type="checkbox" name="fetch_images" value="1" id="fetchImg" checked><label class="form-check-label" for="fetchImg">Add product images from the “Image File” or “Image URL” column</label></div>
        <div class="form-text">“Image File” is a picture already on your server, such as an image pack extracted into <code>public_html/uploads/products/</code>. It is the fastest and most reliable option. “Image URL” pictures are downloaded, checked and resized. Products that already have an image are left alone. Downloads stop at the server’s time limit, so import the same file again with “Update the product” to fetch the rest.</div>
      </div>
      <div class="card-footer text-end"><button class="btn btn-primary" type="submit"><i class="fa-solid fa-file-import"></i> Import products</button></div>
    </form>
    <div class="card mt-4" id="importResult" hidden><div class="card-header"><h6>Result</h6></div><div class="card-body"><div class="stat-strip border rounded-3 mb-3" id="importStats"></div><ul class="small mb-0 ps-3" id="importErrors"></ul></div></div>
  </div>
  <div class="col-lg-5"><div class="card"><div class="card-body small">
    <p><strong>Required:</strong> SKU, Product Name.</p>
    <p class="mb-0"><strong>Optional:</strong> Brand, Category, Subcategory, Description, Specifications, HSN Code, Unit, Selling Price, MRP, Dealer Price, Wholesale Price, GST Rate (0/5/12/18/28), Minimum Stock, Status, Warranty Months, Installation Required (Yes/No), Delivery Info, Opening Stock, Weight (kg), Image File, Image URL.</p>
    <p class="mt-2 mb-0 text-body-secondary">Any other columns in the file (notes, source links) are ignored.</p>
  </div></div></div>
</div>
<script>
(function () {
  var setStock = document.getElementById('setStock'), upd = document.getElementById('exUpd'), skip = document.getElementById('exSkip');
  if (!setStock) return;
  setStock.addEventListener('change', function () { if (setStock.checked) upd.checked = true; });
  skip.addEventListener('change', function () { if (skip.checked) setStock.checked = false; });
})();
document.addEventListener('crm:saved', function (e) {
  var d = e.detail; if (!d || !d.summary) return;
  document.getElementById('importResult').hidden = false;
  document.getElementById('importStats').innerHTML = '<div><small>Created</small><strong>' + d.summary.created + '</strong></div><div><small>Updated</small><strong>' + d.summary.flagged + '</strong></div><div><small>Skipped</small><strong>' + d.summary.skipped + '</strong></div>' + (d.summary.stock_set !== null && d.summary.stock_set !== undefined ? '<div><small>Stock changed</small><strong>' + d.summary.stock_set + '</strong></div>' : '') + (d.summary.images !== undefined ? '<div><small>Images added</small><strong>' + d.summary.images + '</strong></div>' + (d.summary.images_pending ? '<div><small>Images still to fetch</small><strong>' + d.summary.images_pending + '</strong></div>' : '') : '');
  document.getElementById('importErrors').innerHTML = (d.errors || []).map(function (x) { return '<li>' + App.esc(x) + '</li>'; }).join('') || '<li>No problems found.</li>';
});
</script>
