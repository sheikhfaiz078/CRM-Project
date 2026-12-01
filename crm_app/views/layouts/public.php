<?php $companyName = (string)setting('company_name', 'Avon Fitness Maharashtra'); ?><!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title><?= e($title ?? 'Enquiry') ?> · <?= e($companyName) ?></title>
<link rel="icon" href="<?= e(base_path()) ?>/assets/images/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Roboto:ital,wght@0,400;0,500;0,600;0,700;0,800;0,900;1,900&display=swap" rel="stylesheet">
<link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet" crossorigin="anonymous">
<link href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css" rel="stylesheet" crossorigin="anonymous">
<link href="<?= e(asset('css/style.css')) ?>" rel="stylesheet">
<link href="<?= e(asset('css/avon.css')) ?>" rel="stylesheet">
</head>
<body class="public-body<?= !empty($printable) ? ' printable' : '' ?>">
<main class="public-wrap">
  <?= $content ?>
</main>
</body>
</html>
