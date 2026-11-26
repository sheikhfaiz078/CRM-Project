<?php
/** @var string $docTitle @var array $meta [label => value] */
$co = [
    'name' => setting('company_name', ''), 'tag' => setting('company_tagline', ''), 'address' => setting('company_address', ''), 'city' => setting('company_city', ''),
    'pin' => setting('company_pincode', ''), 'state' => state_name((string)setting('company_state_code', '')), 'phone' => setting('company_phone', ''),
    'email' => setting('company_email', ''), 'web' => setting('company_website', ''), 'gstin' => setting('company_gstin', ''), 'pan' => setting('company_pan', ''),
];
$logo = (string)setting('company_logo', '');
?>
<header class="d-head">
  <div class="d-brand">
    <img src="<?= e($logo !== '' ? public_upload_url($logo) : base_path() . '/assets/images/logo.svg') ?>" alt="">
    <div>
      <h1><?= e($co['name']) ?></h1>
      <?php if ($co['tag']): ?><div class="tag"><?= e($co['tag']) ?></div><?php endif; ?>
      <p><?= e(implode(', ', array_filter([$co['address'], $co['city'], $co['state'], $co['pin']]))) ?></p>
      <p><?= e(implode(' · ', array_filter([$co['phone'], $co['email'], $co['web']]))) ?></p>
      <?php if ($co['gstin'] || $co['pan']): ?><p><?= $co['gstin'] ? '<strong>GSTIN:</strong> ' . e($co['gstin']) : '' ?><?= $co['pan'] ? ' &nbsp;<strong>PAN:</strong> ' . e($co['pan']) : '' ?></p><?php endif; ?>
    </div>
  </div>
  <div class="d-title">
    <h2><?= e($docTitle) ?></h2>
    <table class="d-meta"><?php foreach ($meta as $k => $v): if ($v === null || $v === '') continue; ?><tr><td><?= e($k) ?></td><td><?= e($v) ?></td></tr><?php endforeach; ?></table>
  </div>
</header>
