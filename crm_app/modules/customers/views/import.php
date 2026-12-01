<div class="page-head">
  <div>
    <div class="crumbs"><a href="<?= e(url('customers')) ?>">Customers</a><i class="fa-solid fa-chevron-right"></i>Import</div>
    <h1 class="page-title">Import customers</h1>
    <p class="page-sub">Upload an Excel (.xlsx) or CSV file. Check it first: nothing is saved until you import. Rows with errors and customers whose mobile number already exists are skipped, never overwritten.</p>
  </div>
  <div class="page-actions">
    <a class="btn btn-light" href="<?= e(url('customers/template', ['format' => 'xlsx'])) ?>"><i class="fa-regular fa-file-excel"></i> Excel template</a>
    <a class="btn btn-light" href="<?= e(url('customers/template', ['format' => 'csv'])) ?>"><i class="fa-solid fa-file-csv"></i> CSV template</a>
  </div>
</div>
<div class="row g-4">
  <div class="col-lg-7">
    <form class="card" method="post" action="<?= e(url('customers/import')) ?>" enctype="multipart/form-data" data-ajax id="importForm">
      <?= csrf_field() ?>
      <input type="hidden" name="mode" value="preview" id="importMode">
      <div class="card-body">
        <div class="mb-3"><label class="form-label" for="importFile">File <span class="req">*</span></label><input id="importFile" type="file" name="file" class="form-control" accept=".csv,.xlsx,.txt" required><div class="form-text">Up to 5,000 rows and 10 MB per file. The first row must contain column headings.</div></div>
        <div class="mb-3"><label class="form-label" for="importManager">Account manager for imported customers</label><select id="importManager" name="account_manager_id" class="form-select"><?= options($users, null, 'None') ?></select><div class="form-text">An "Account Manager Email" column overrides this per row.</div></div>
      </div>
      <div class="card-footer d-flex justify-content-end gap-2">
        <button type="submit" class="btn btn-light" data-mode="preview"><i class="fa-solid fa-magnifying-glass"></i> Check file</button>
        <button type="submit" class="btn btn-primary" data-mode="import"><i class="fa-solid fa-file-import"></i> Import customers</button>
      </div>
    </form>
    <div class="card mt-4" id="importResult" hidden>
      <div class="card-header"><h6 id="importTitle">Result</h6></div>
      <div class="card-body"><div class="stat-strip border rounded-3 mb-3" id="importStats"></div><ul class="small mb-0 ps-3" id="importErrors"></ul></div>
    </div>
  </div>
  <div class="col-lg-5">
    <div class="card">
      <div class="card-header"><h6>Recognised columns</h6></div>
      <div class="card-body small">
        <p class="mb-2"><strong>Required:</strong> Name, Mobile.</p>
        <p class="mb-2"><strong>Optional:</strong> Company, Alternate Mobile, Email, Customer Type (B2B/B2C), Customer Category, Business Category, GSTIN, PAN, Address, Address Line 2, City, State (name or GST code), PIN Code, Account Manager Email, Notes.</p>
        <p class="mb-0 text-body-secondary">A GSTIN must match the state. Save from Excel as "CSV UTF-8" or upload the .xlsx file directly.</p>
      </div>
    </div>
  </div>
</div>
<script>
document.querySelectorAll('#importForm [data-mode]').forEach(function (b) {
  b.addEventListener('click', function () { document.getElementById('importMode').value = b.getAttribute('data-mode'); });
});
document.addEventListener('crm:saved', function (e) {
  var d = e.detail; if (!d || !d.summary) return;
  var box = document.getElementById('importResult'); box.hidden = false;
  document.getElementById('importTitle').textContent = d.summary.preview ? 'Check result (nothing saved)' : 'Import result';
  document.getElementById('importStats').innerHTML = '<div><small>' + (d.summary.preview ? 'Ready to import' : 'Imported') + '</small><strong>' + d.summary.created + '</strong></div><div><small>Skipped</small><strong>' + d.summary.skipped + '</strong></div>';
  document.getElementById('importErrors').innerHTML = (d.errors || []).map(function (x) { return '<li>' + App.esc(x) + '</li>'; }).join('') || '<li>No problems found.</li>';
  box.scrollIntoView({ behavior: 'smooth' });
});
</script>
