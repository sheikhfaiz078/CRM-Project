<div class="page-head">
  <div>
    <div class="crumbs"><a href="<?= e(url('leads')) ?>">Leads</a><i class="fa-solid fa-chevron-right"></i>Import</div>
    <h1 class="page-title">Import leads</h1>
    <p class="page-sub">Upload an Excel (.xlsx) or CSV file. Each row becomes a lead with its own Lead ID, activity history and duplicate check.</p>
  </div>
  <div class="page-actions">
    <a class="btn btn-light" href="<?= e(url('leads/template', ['format' => 'xlsx'])) ?>"><i class="fa-regular fa-file-excel"></i> Excel template</a>
    <a class="btn btn-light" href="<?= e(url('leads/template', ['format' => 'csv'])) ?>"><i class="fa-solid fa-file-csv"></i> CSV template</a>
  </div>
</div>
<div class="row g-4">
  <div class="col-lg-7">
    <form class="card" method="post" action="<?= e(url('leads/import')) ?>" enctype="multipart/form-data" data-ajax id="importForm">
      <?= csrf_field() ?>
      <div class="card-body">
        <div class="mb-3"><label class="form-label">File <span class="req">*</span></label><input type="file" name="file" class="form-control" accept=".csv,.xlsx,.txt" required><div class="form-text">Up to 5,000 rows and 10 MB per file. The first row must contain column headings.</div></div>
        <div class="row g-3">
          <div class="col-md-6"><label class="form-label">Default lead source</label><select name="source_id" class="form-select"><?= options($sources, null, 'Use the file’s “Lead Source” column') ?></select></div>
          <div class="col-md-6"><label class="form-label">Assign imported leads to</label><select name="assigned_to" class="form-select"><?= options($users, null, setting('assignment_mode', 'manual') === 'round_robin' ? 'Round-robin (automatic)' : 'Leave unassigned') ?></select><div class="form-text">An “Assigned To Email” column overrides this per row.</div></div>
          <div class="col-12">
            <label class="form-label">When a row matches an existing mobile number or e-mail</label>
            <div class="form-check"><input class="form-check-input" type="radio" name="duplicates" value="skip" id="dupSkip" checked><label class="form-check-label" for="dupSkip">Skip the row (recommended)</label></div>
            <div class="form-check"><input class="form-check-input" type="radio" name="duplicates" value="flag" id="dupFlag"><label class="form-check-label" for="dupFlag">Import it and send it to the duplicate-review queue</label></div>
          </div>
        </div>
      </div>
      <div class="card-footer d-flex justify-content-end"><button type="submit" class="btn btn-primary"><i class="fa-solid fa-file-import"></i> Import leads</button></div>
    </form>
    <div class="card mt-4" id="importResult" hidden>
      <div class="card-header"><h6>Import result</h6></div>
      <div class="card-body"><div class="stat-strip border rounded-3 mb-3" id="importStats"></div><ul class="small mb-0 ps-3" id="importErrors"></ul></div>
    </div>
  </div>
  <div class="col-lg-5">
    <div class="card">
      <div class="card-header"><h6>Recognised columns</h6></div>
      <div class="card-body small">
        <p class="mb-2"><strong>Required:</strong> Full Name, Mobile.</p>
        <p class="mb-2"><strong>Optional:</strong> Email, Alternate Mobile, Company, City, State, Country, Address, PIN Code, Customer Type (B2B/B2C), Customer Category, Business Category, Gym Type, Business Name, Business Size, Gym Members, Current Setup, New or Existing, Requirement, Estimated Budget, Purchase Timeline, Lead Source, Marketing Channel, Campaign, Ad Set, Ad, Platform, Landing Page, UTM Source, UTM Medium, UTM Campaign, Priority, Assigned To Email, Lead Creation Date.</p>
        <p class="mb-0 text-body-secondary">Column names are matched loosely (e.g. “Phone” works for Mobile). Exports from Facebook Lead Ads, IndiaMART and Justdial usually import without changes.</p>
      </div>
    </div>
  </div>
</div>
<script>
document.addEventListener('crm:saved', function (e) {
  var d = e.detail; if (!d || !d.summary) return;
  var box = document.getElementById('importResult'); box.hidden = false;
  document.getElementById('importStats').innerHTML = '<div><small>Created</small><strong>' + d.summary.created + '</strong></div><div><small>Skipped</small><strong>' + d.summary.skipped + '</strong></div><div><small>Flagged duplicates</small><strong>' + d.summary.flagged + '</strong></div>';
  document.getElementById('importErrors').innerHTML = (d.errors || []).map(function (x) { return '<li>' + App.esc(x) + '</li>'; }).join('') || '<li>No problems found.</li>';
  box.scrollIntoView({ behavior: 'smooth' });
});
</script>
