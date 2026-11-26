<?php $companyName = (string)setting('company_name', 'GymSales CRM'); $flash = take_flash(); ?><!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="csrf-token" content="<?= e(csrf_token()) ?>">
<meta name="base-path" content="<?= e(base_path()) ?>">
<meta name="route-prefix" content="<?= e(route_prefix()) ?>">
<title><?= e($title ?? 'Sign in') ?> · <?= e($companyName) ?></title>
<link rel="icon" href="<?= e(base_path()) ?>/assets/images/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Manrope:wght@400;500;600;700&display=swap" rel="stylesheet">
<link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet" crossorigin="anonymous">
<link href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css" rel="stylesheet" crossorigin="anonymous">
<link href="<?= e(asset('css/style.css')) ?>" rel="stylesheet">
</head>
<body class="auth-body">
<main class="auth-wrap">
  <section class="auth-panel">
    <div class="auth-brand">
      <img src="<?= e(company_logo_url()) ?>" alt="" class="brand-logo">
      <div><strong><?= e($companyName) ?></strong><small>Gym Equipment Sales CRM</small></div>
    </div>
    <?= $content ?>
    <p class="auth-foot">Protected system. Access is logged.</p>
  </section>
  <section class="auth-aside" aria-hidden="true">
    <div class="auth-aside-inner">
      <p class="eyebrow">Every enquiry, accounted for</p>
      <h2>From first call to final installation.</h2>
      <ul>
        <li><i class="fa-solid fa-check"></i> Leads, follow-ups and pipeline in one place</li>
        <li><i class="fa-solid fa-check"></i> GST-ready quotations, orders and invoices</li>
        <li><i class="fa-solid fa-check"></i> Delivery, installation and service tracking</li>
      </ul>
    </div>
  </section>
</main>
<div class="toast-container position-fixed top-0 end-0 p-3" id="toastStack" aria-live="polite"></div>
<script>window.__flash = <?= json_encode($flash, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) ?>;</script>
<script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js" crossorigin="anonymous"></script>
<script src="<?= e(asset('js/app.js')) ?>"></script>
</body>
</html>
