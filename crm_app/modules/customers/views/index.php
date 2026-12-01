<div class="page-head">
  <div><h1 class="page-title">Customers</h1><p class="page-sub"><?= num($page['total']) ?> customer<?= $page['total'] === 1 ? '' : 's' ?> · converted leads keep their full history</p></div>
  <div class="page-actions">
    <?php if (Auth::can('customers.export')): ?>
    <div class="dropdown"><button class="btn btn-light dropdown-toggle" data-bs-toggle="dropdown" type="button"><i class="fa-solid fa-file-export"></i> Export</button>
      <ul class="dropdown-menu dropdown-menu-end">
        <li><a class="dropdown-item" href="<?= e(url('customers/export') . query_with(['format' => 'xlsx', 'page' => null])) ?>"><i class="fa-regular fa-file-excel"></i> Excel (.xlsx)</a></li>
        <li><a class="dropdown-item" href="<?= e(url('customers/export') . query_with(['format' => 'csv', 'page' => null])) ?>"><i class="fa-solid fa-file-csv"></i> CSV</a></li>
      </ul></div>
    <?php endif; ?>
    <?php if (Auth::can('customers.create')): ?><a href="<?= e(url('customers/import')) ?>" class="btn btn-light"><i class="fa-solid fa-file-import"></i> Import</a><?php endif; ?>
    <?php if (Auth::can('customers.create')): ?><a href="<?= e(url('customers/create')) ?>" class="btn btn-primary"><i class="fa-solid fa-plus"></i> Add customer</a><?php endif; ?>
  </div>
</div>
<div class="card">
  <form method="get" class="filters">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="customers"><?php endif; ?>
    <div class="f-search"><label>Search</label><input type="search" name="q" value="<?= e(input('q', '')) ?>" class="form-control form-control-sm" placeholder="Name, mobile, email, company, GSTIN, ID"></div>
    <div class="f-item"><label>Category</label><select name="customer_category" class="form-select form-select-sm"><?= options(lists('customer_category'), input('customer_category'), 'All') ?></select></div>
    <div class="f-item"><label>Type</label><select name="customer_type" class="form-select form-select-sm"><?= options(['B2B' => 'B2B', 'B2C' => 'B2C'], input('customer_type'), 'All') ?></select></div>
    <div class="f-item"><label>Account manager</label><select name="account_manager_id" class="form-select form-select-sm"><?= options($users, input('account_manager_id'), 'Anyone') ?></select></div>
    <div class="f-item"><label>City</label><input name="city" value="<?= e(input('city', '')) ?>" class="form-control form-control-sm"></div>
    <div class="f-item"><label>Status</label><select name="status" class="form-select form-select-sm"><?= options(['active' => 'Active', 'inactive' => 'Deactivated'], input('status'), 'All') ?></select></div>
    <div class="f-item"><label>Balance</label><select name="outstanding" class="form-select form-select-sm"><?= options(['1' => 'Has outstanding'], input('outstanding'), 'Any') ?></select></div>
    <div class="d-flex gap-2 ms-auto"><a href="<?= e(url('customers')) ?>" class="btn btn-sm btn-light">Reset</a><button class="btn btn-sm btn-primary" type="submit">Apply</button></div>
  </form>
  <?php if (!$page['rows']): ?>
    <?= empty_state('No customers found', 'Customers are created when you convert a lead, or you can add one directly.', 'fa-solid fa-building-user') ?>
  <?php else: ?>
  <div class="table-responsive">
    <table class="table table-hover table-stack align-middle">
      <thead><tr><th><a href="<?= e(query_with(['sort' => 'name', 'dir' => input('dir') === 'asc' ? 'desc' : 'asc'])) ?>">Customer</a></th><th>Contact</th><th>Category</th><th>Manager</th><th class="num">Orders</th><th class="num"><a href="<?= e(query_with(['sort' => 'value', 'dir' => 'desc'])) ?>">Purchase value</a></th><th class="num"><a href="<?= e(query_with(['sort' => 'outstanding', 'dir' => 'desc'])) ?>">Outstanding</a></th><th>Since</th></tr></thead>
      <tbody>
      <?php foreach ($page['rows'] as $c): ?>
        <tr data-href="<?= e(url('customers/view', ['id' => $c['id']])) ?>" class="cursor-pointer">
          <td data-label="Customer"><a class="cell-title" href="<?= e(url('customers/view', ['id' => $c['id']])) ?>"><?= e($c['name']) ?></a><span class="cell-sub"><?= e($c['customer_code']) ?><?= $c['company_name'] ? ' · ' . e($c['company_name']) : '' ?><?= $c['city'] ? ' · ' . e($c['city']) : '' ?></span></td>
          <td data-label="Contact"><span class="tnum"><?= e($c['mobile']) ?></span><span class="cell-sub"><?= e($c['email'] ?? '') ?></span></td>
          <td data-label="Category"><?= e($c['customer_category'] ?? '—') ?><span class="cell-sub"><?= e($c['customer_type']) ?><?= $c['gstin'] ? ' · GST' : '' ?></span></td>
          <td data-label="Manager"><?= e($c['manager'] ?? '—') ?></td>
          <td data-label="Orders" class="num"><?= num($c['orders_count']) ?></td>
          <td data-label="Value" class="num"><?= e(inr($c['purchase_value'])) ?></td>
          <td data-label="Outstanding" class="num <?= (float)$c['outstanding'] > 0 ? 'text-danger fw-600' : '' ?>"><?= e(inr($c['outstanding'])) ?></td>
          <td data-label="Since"><?= e(fdate($c['customer_since'])) ?></td>
        </tr>
      <?php endforeach; ?>
      </tbody>
    </table>
  </div>
  <?php partial('pagination', ['p' => $page]); ?>
  <?php endif; ?>
</div>
