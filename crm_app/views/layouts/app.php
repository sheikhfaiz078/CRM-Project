<?php
/** @var string $content */
$user = Auth::user();
$pageTitle = $title ?? 'Dashboard';
$activeNav = $active ?? '';
$unread = (int)DB::val('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0', [Auth::id()]);
$flash = take_flash();
$companyName = (string)setting('company_name', 'Avon Fitness Maharashtra');
?><!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="csrf-token" content="<?= e(csrf_token()) ?>">
<meta name="base-path" content="<?= e(base_path()) ?>">
<meta name="route-prefix" content="<?= e(route_prefix()) ?>">
<meta name="robots" content="noindex, nofollow">
<title><?= e($pageTitle) ?> · <?= e($companyName) ?></title>
<link rel="icon" href="<?= e(base_path()) ?>/assets/images/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Roboto:ital,wght@0,400;0,500;0,600;0,700;0,800;0,900;1,900&display=swap" rel="stylesheet">
<link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet" crossorigin="anonymous">
<link href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css" rel="stylesheet" crossorigin="anonymous">
<link href="https://cdn.jsdelivr.net/npm/tom-select@2.3.1/dist/css/tom-select.bootstrap5.min.css" rel="stylesheet" crossorigin="anonymous">
<link href="<?= e(asset('css/style.css')) ?>" rel="stylesheet">
<link href="<?= e(asset('css/responsive.css')) ?>" rel="stylesheet">
<link href="<?= e(asset('css/avon.css')) ?>" rel="stylesheet">
</head>
<body>
<div class="app-shell">
  <?php include APP_ROOT . '/views/partials/sidebar.php'; ?>
  <div class="app-main">
    <header class="topbar">
      <button class="btn btn-icon d-lg-none" type="button" data-bs-toggle="offcanvas" data-bs-target="#sidebar" aria-label="Open menu"><i class="fa-solid fa-bars"></i></button>
      <div class="global-search" role="search">
        <i class="fa-solid fa-magnifying-glass"></i>
        <input type="search" id="globalSearch" placeholder="Search leads, customers, mobile, SKU, quotation, order, invoice…" autocomplete="off" aria-label="Global search">
        <kbd class="d-none d-md-inline">/</kbd>
        <div class="search-results shadow-lg" id="globalSearchResults" hidden></div>
      </div>
      <div class="topbar-actions">
        <?php if (Auth::can('leads.create')): ?>
        <button class="btn btn-primary btn-sm d-none d-sm-inline-flex" type="button" data-bs-toggle="modal" data-bs-target="#quickLeadModal"><i class="fa-solid fa-plus"></i><span>Quick lead</span></button>
        <button class="btn btn-icon d-sm-none" type="button" data-bs-toggle="modal" data-bs-target="#quickLeadModal" aria-label="Quick add lead"><i class="fa-solid fa-plus"></i></button>
        <?php endif; ?>
        <div class="dropdown">
          <button class="btn btn-icon position-relative" type="button" data-bs-toggle="dropdown" data-bs-auto-close="outside" id="notifBell" aria-label="Notifications">
            <i class="fa-regular fa-bell"></i>
            <span class="notif-dot" id="notifCount" <?= $unread ? '' : 'hidden' ?>><?= $unread > 99 ? '99+' : $unread ?></span>
          </button>
          <div class="dropdown-menu dropdown-menu-end notif-menu p-0">
            <div class="notif-head"><strong>Notifications</strong><button class="btn btn-link btn-sm p-0" type="button" id="notifMarkAll">Mark all read</button></div>
            <div id="notifList" class="notif-list"><div class="p-4 text-center text-muted small">Loading…</div></div>
            <a class="notif-foot" href="<?= e(url('notifications')) ?>">View all notifications</a>
          </div>
        </div>
        <div class="dropdown">
          <button class="btn user-chip" type="button" data-bs-toggle="dropdown" aria-label="Account menu">
            <?= avatar($user['name']) ?>
            <span class="d-none d-md-flex flex-column text-start lh-sm"><strong><?= e($user['name']) ?></strong><small><?= e($user['role_name']) ?></small></span>
            <i class="fa-solid fa-chevron-down small d-none d-md-inline"></i>
          </button>
          <ul class="dropdown-menu dropdown-menu-end">
            <li><a class="dropdown-item" href="<?= e(url('profile')) ?>"><i class="fa-regular fa-user"></i> My profile</a></li>
            <li><a class="dropdown-item" href="<?= e(url('notifications/preferences')) ?>"><i class="fa-regular fa-bell"></i> Notification preferences</a></li>
            <li><hr class="dropdown-divider"></li>
            <li>
              <form method="post" action="<?= e(url('logout')) ?>" class="m-0"><?= csrf_field() ?>
                <button class="dropdown-item text-danger" type="submit"><i class="fa-solid fa-arrow-right-from-bracket"></i> Sign out</button>
              </form>
            </li>
          </ul>
        </div>
      </div>
    </header>

    <main class="content" id="main">
      <?= $content ?>
    </main>
    <footer class="app-footer">
      <span>&copy; <?= date('Y') ?> <?= e($companyName) ?></span>
      <span>Avon Fitness CRM v<?= e(APP_VERSION) ?></span>
    </footer>
  </div>
</div>

<?php include APP_ROOT . '/views/partials/global_modals.php'; ?>

<div class="toast-container position-fixed top-0 end-0 p-3" id="toastStack" aria-live="polite"></div>
<div class="page-loader" id="pageLoader" hidden><span></span></div>

<script>window.__flash = <?= json_encode($flash, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) ?>;</script>
<script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js" crossorigin="anonymous"></script>
<script src="https://cdn.jsdelivr.net/npm/tom-select@2.3.1/dist/js/tom-select.complete.min.js" crossorigin="anonymous"></script>
<?php if (!empty($charts)): ?><script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js" crossorigin="anonymous"></script><?php endif; ?>
<?php if (!empty($sortable)): ?><script src="https://cdn.jsdelivr.net/npm/sortablejs@1.15.2/Sortable.min.js" crossorigin="anonymous"></script><?php endif; ?>
<script src="<?= e(asset('js/app.js')) ?>"></script>
<?php foreach (($scripts ?? []) as $s): ?><script src="<?= e(asset('js/' . $s)) ?>"></script>
<?php endforeach; ?>
</body>
</html>
