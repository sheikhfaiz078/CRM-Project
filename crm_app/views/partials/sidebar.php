<?php
$nav = [
    ['dashboard', 'Dashboard', 'fa-solid fa-chart-pie', 'dashboard', ['dashboard.view']],
    ['leads', 'Leads', 'fa-solid fa-user-plus', 'leads', ['leads.view']],
    ['customers', 'Customers', 'fa-solid fa-building-user', 'customers', ['customers.view']],
    ['pipeline', 'Sales Pipeline', 'fa-solid fa-table-columns', 'pipeline', ['pipeline.view']],
    ['products', 'Products & Equipment', 'fa-solid fa-dumbbell', 'products', ['products.view']],
    ['quotations', 'Quotations', 'fa-solid fa-file-invoice', 'quotations', ['quotations.view']],
    ['orders', 'Orders', 'fa-solid fa-box', 'orders', ['orders.view']],
    ['payments', 'Payments', 'fa-solid fa-indian-rupee-sign', 'payments', ['payments.view', 'invoices.view']],
    ['inventory', 'Inventory', 'fa-solid fa-warehouse', 'inventory', ['inventory.view']],
    ['followups', 'Follow-ups', 'fa-solid fa-phone-volume', 'followups', ['followups.view']],
    ['whatsapp', 'WhatsApp', 'fa-brands fa-whatsapp', 'whatsapp', ['whatsapp.use', 'whatsapp.manage']],
    ['tasks', 'Tasks', 'fa-solid fa-list-check', 'tasks', ['tasks.view']],
    ['team', 'Sales Team', 'fa-solid fa-users', 'team', ['team.view', 'users.manage']],
    ['campaigns', 'Marketing Campaigns', 'fa-solid fa-bullhorn', 'campaigns', ['campaigns.view']],
    ['reports', 'Reports & Analytics', 'fa-solid fa-chart-line', 'reports', ['reports.leads', 'reports.sales', 'reports.financial']],
    ['suppliers', 'Suppliers', 'fa-solid fa-truck-field', 'suppliers', ['suppliers.view']],
    ['services', 'Service & Installation', 'fa-solid fa-screwdriver-wrench', 'services', ['services.view']],
    ['notifications', 'Notifications', 'fa-regular fa-bell', 'notifications', []],
    ['settings', 'Settings', 'fa-solid fa-gear', 'settings', ['settings.manage', 'roles.manage', 'audit.view', 'backup.manage', 'integrations.manage', 'whatsapp.templates']],
];
$badges = [];
if (Auth::can('followups.view')) {
    [$fs, $fp] = Scope::followups('f');
    $badges['followups'] = (int)DB::val("SELECT COUNT(*) FROM followups f WHERE f.status = 'pending' AND f.scheduled_at < NOW()" . $fs, $fp);
}
if (Auth::canAny('whatsapp.use', 'whatsapp.manage') && WaAutomation::ready()) {
    $waAll = Auth::canAny('whatsapp.inbox_all', 'whatsapp.manage');
    $badges['whatsapp'] = (int)DB::val('SELECT COUNT(*) FROM wa_contacts c LEFT JOIN leads l ON l.id = c.lead_id LEFT JOIN customers cu ON cu.id = c.customer_id WHERE c.unread > 0'
        . ($waAll ? '' : ' AND (l.assigned_to = ? OR cu.account_manager_id = ?)'), $waAll ? [] : [Auth::id(), Auth::id()]);
}
if (Auth::can('quotations.approve')) {
    $badges['quotations'] = (int)DB::val("SELECT COUNT(*) FROM quotations WHERE status = 'pending_approval' AND deleted_at IS NULL");
}
$companyName = (string)setting('company_name', 'GymSales CRM');
?>
<aside class="sidebar offcanvas-lg offcanvas-start" tabindex="-1" id="sidebar" aria-label="Main navigation">
  <div class="sidebar-brand">
    <a href="<?= e(url('dashboard')) ?>" class="brand-link">
      <img src="<?= e(company_logo_url()) ?>" alt="" class="brand-logo">
      <span class="brand-text"><strong title="<?= e($companyName) ?>"><?= e(str_limit($companyName, 48)) ?></strong><small>Sales CRM</small></span>
    </a>
    <button type="button" class="btn-close d-lg-none" data-bs-dismiss="offcanvas" data-bs-target="#sidebar" aria-label="Close"></button>
  </div>
  <nav class="sidebar-nav">
    <?php foreach ($nav as [$key, $label, $icon, $route, $perms]):
        if ($perms && !Auth::canAny(...$perms)) {
            continue;
        } ?>
      <a href="<?= e(url($route)) ?>" class="nav-item<?= $activeNav === $key ? ' active' : '' ?>"<?= $activeNav === $key ? ' aria-current="page"' : '' ?>>
        <i class="<?= e($icon) ?>"></i><span><?= e($label) ?></span>
        <?php if (!empty($badges[$key])): ?><em class="nav-badge<?= $key === 'followups' ? ' danger' : '' ?>" title="<?= $key === 'followups' ? 'Overdue follow-ups' : 'Awaiting approval' ?>"><?= (int)$badges[$key] ?></em><?php endif; ?>
      </a>
    <?php endforeach; ?>
  </nav>
  <div class="sidebar-foot">
    <span class="dot-live"></span> Signed in as <?= e(Auth::user()['role_name']) ?>
  </div>
</aside>
