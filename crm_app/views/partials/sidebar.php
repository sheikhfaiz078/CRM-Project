<?php
// Menu in sections, as in the Avon Fitness CRM design. Each item: key, label, icon, route, permissions
// (any one is enough; empty = everyone signed in). Sections with no visible item are hidden.
$sections = [
    ['', [
        ['dashboard', 'Dashboard', 'fa-solid fa-chart-pie', 'dashboard', ['dashboard.view']],
    ]],
    ['Sales & CRM', [
        ['leads', 'Leads', 'fa-solid fa-user-plus', 'leads', ['leads.view']],
        ['pipeline', 'Sales Pipeline', 'fa-solid fa-table-columns', 'pipeline', ['pipeline.view']],
        ['transfers', 'Lead Transfers', 'fa-solid fa-right-left', 'leads/transfers', ['leads.assign', 'leads.view_all']],
        ['followups', 'Follow-ups', 'fa-solid fa-phone-volume', 'followups', ['followups.view']],
        ['customers', 'Customers', 'fa-solid fa-building-user', 'customers', ['customers.view']],
        ['tasks', 'Tasks', 'fa-solid fa-list-check', 'tasks', ['tasks.view']],
        ['qr', 'QR Campaigns', 'fa-solid fa-qrcode', 'qr', ['campaigns.view']],
        ['campaigns', 'Marketing Campaigns', 'fa-solid fa-bullhorn', 'campaigns', ['campaigns.view']],
    ]],
    ['Product Management', [
        ['products', 'Products & Equipment', 'fa-solid fa-dumbbell', 'products', ['products.view']],
        ['pricing', 'Product Pricing', 'fa-solid fa-tags', 'pricing', ['products.view']],
        ['inventory', 'Inventory', 'fa-solid fa-warehouse', 'inventory', ['inventory.view']],
        ['suppliers', 'Suppliers', 'fa-solid fa-truck-field', 'suppliers', ['suppliers.view']],
    ]],
    ['Sales Documents', [
        ['quotations', 'Quotations', 'fa-solid fa-file-invoice', 'quotations', ['quotations.view']],
        ['orders', 'Orders', 'fa-solid fa-box', 'orders', ['orders.view']],
        ['payments', 'Invoices & Payments', 'fa-solid fa-indian-rupee-sign', 'payments', ['payments.view', 'invoices.view']],
        ['services', 'Service & Installation', 'fa-solid fa-screwdriver-wrench', 'services', ['services.view']],
    ]],
    ['Communication', [
        ['whatsapp', 'WhatsApp', 'fa-brands fa-whatsapp', 'whatsapp', ['whatsapp.use', 'whatsapp.manage']],
        ['meta', 'Meta Lead Ads', 'fa-brands fa-meta', 'meta', ['integrations.manage', 'leads.view_all']],
        ['notifications', 'Notifications', 'fa-regular fa-bell', 'notifications', []],
    ]],
    ['Management', [
        ['team', 'Sales Team', 'fa-solid fa-users', 'team', ['team.view', 'users.manage']],
        ['reports', 'Reports & Analytics', 'fa-solid fa-chart-line', 'reports', ['reports.leads', 'reports.sales', 'reports.financial']],
        ['settings', 'Settings', 'fa-solid fa-gear', 'settings', ['settings.manage', 'roles.manage', 'audit.view', 'backup.manage', 'integrations.manage', 'whatsapp.templates']],
    ]],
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
$visible = static fn(array $perms): bool => !$perms || Auth::canAny(...$perms);
?>
<aside class="sidebar offcanvas-lg offcanvas-start" tabindex="-1" id="sidebar" aria-label="Main navigation">
  <div class="sidebar-brand">
    <a href="<?= e(url('dashboard')) ?>" class="brand-link" aria-label="Avon Fitness Maharashtra: dashboard">
      <img src="<?= e(base_path()) ?>/assets/images/avon-fitness-logo-white.png" alt="Avon Fitness" class="brand-logo-wide" width="600" height="284">
      <span class="brand-region">MAHARASHTRA</span>
      <span class="brand-sub">CRM &amp; Business Management System</span>
    </a>
    <button type="button" class="btn-close d-lg-none" data-bs-dismiss="offcanvas" data-bs-target="#sidebar" aria-label="Close"></button>
  </div>
  <nav class="sidebar-nav">
    <?php foreach ($sections as [$section, $items]):
        $items = array_filter($items, static fn($item) => $visible($item[4]));
        if (!$items) {
            continue;
        }
        if ($section !== ''): ?>
      <div class="nav-section"><?= e($section) ?></div>
    <?php endif;
        foreach ($items as [$key, $label, $icon, $route]): ?>
      <a href="<?= e(url($route)) ?>" class="nav-item<?= $activeNav === $key ? ' active' : '' ?>"<?= $activeNav === $key ? ' aria-current="page"' : '' ?>>
        <i class="<?= e($icon) ?>"></i><span><?= e($label) ?></span>
        <?php if (!empty($badges[$key])): ?><em class="nav-badge<?= $key === 'followups' ? ' danger' : '' ?>" title="<?= $key === 'followups' ? 'Overdue follow-ups' : 'Awaiting approval' ?>"><?= (int)$badges[$key] ?></em><?php endif; ?>
      </a>
    <?php endforeach;
    endforeach; ?>
  </nav>
  <div class="sidebar-foot">
    <span class="dot-live"></span> Signed in as <?= e(Auth::user()['role_name']) ?>
  </div>
</aside>
