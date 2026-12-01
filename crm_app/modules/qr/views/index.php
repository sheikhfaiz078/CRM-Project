<?php
$manage = Auth::can('campaigns.manage');
$base = rtrim((string)config('app_url', ''), '/');
?>
<div class="page-head">
  <div>
    <p class="brand-kicker mb-1">Sales &amp; CRM</p>
    <h1 class="page-title">QR enquiry codes</h1>
    <p class="page-sub">One code per poster, brochure, stall or vehicle. Scanning opens a short enquiry form; each enquiry becomes a lead with its campaign and source, assigned to the executive you choose.</p>
  </div>
  <div class="page-actions">
    <?php if ($manage): ?><button type="button" class="btn btn-primary" data-modal="<?= e(url('qr/form')) ?>" data-modal-size="lg"><i class="fa-solid fa-plus"></i> New QR code</button><?php endif; ?>
  </div>
</div>
<div class="card">
  <?php if (!$rows): ?>
    <?= empty_state('No QR codes yet', 'Create a code, print it, and every scan-and-enquire arrives as a lead.', 'fa-solid fa-qrcode',
        $manage ? '<button type="button" class="btn btn-primary btn-sm" data-modal="' . e(url('qr/form')) . '" data-modal-size="lg"><i class="fa-solid fa-plus"></i> New QR code</button>' : '') ?>
  <?php else: ?>
  <div class="table-responsive">
    <table class="table table-stack align-middle">
      <thead><tr><th>Code</th><th>Campaign / source</th><th>Leads go to</th><th class="num">Scans</th><th class="num">Leads</th><th class="num">Conversion</th><th>Status</th><th class="col-actions"></th></tr></thead>
      <tbody>
      <?php foreach ($rows as $r): $link = $base . '/q/' . $r['code']; ?>
        <tr>
          <td data-label="Code">
            <span class="cell-title"><?= e($r['name']) ?></span>
            <span class="cell-sub"><?= e($r['location'] ?? '') ?><?= $r['location'] ? ' · ' : '' ?><a href="<?= e($link) ?>" target="_blank" rel="noopener"><?= e($link) ?></a></span>
          </td>
          <td data-label="Campaign"><?= e($r['campaign_name'] ?? 'No campaign') ?><span class="cell-sub"><?= e($r['source_name'] ?? 'QR Code') ?></span></td>
          <td data-label="Leads go to"><?= e($r['assignee'] ?? (setting('assignment_mode', 'manual') === 'round_robin' ? 'Round-robin' : 'Unassigned')) ?></td>
          <td data-label="Scans" class="num tnum"><?= num((int)$r['scans']) ?><span class="cell-sub"><?= $r['last_scan_at'] ? 'last ' . e(fdatetime($r['last_scan_at'])) : 'not scanned yet' ?></span></td>
          <td data-label="Leads" class="num tnum"><?= num((int)$r['leads']) ?></td>
          <td data-label="Conversion" class="num tnum"><?= $r['scans'] > 0 ? e(number_format($r['leads'] * 100 / $r['scans'], 1)) . '%' : '' ?></td>
          <td data-label="Status"><?= $r['is_active'] ? '<span class="badge text-bg-success">Active</span>' : '<span class="badge text-bg-secondary">Paused</span>' ?></td>
          <td class="col-actions">
            <div class="d-flex gap-1 justify-content-end">
              <a class="icon-btn" href="<?= e(url('qr/print', ['id' => $r['id']])) ?>" target="_blank" rel="noopener" title="Print poster" aria-label="Print poster for <?= e($r['name']) ?>"><i class="fa-solid fa-print"></i></a>
              <button class="icon-btn" data-copy="<?= e($link) ?>" title="Copy link" aria-label="Copy link for <?= e($r['name']) ?>"><i class="fa-regular fa-copy"></i></button>
              <?php if ($manage): ?>
              <button class="icon-btn" data-modal="<?= e(url('qr/form', ['id' => $r['id']])) ?>" data-modal-size="lg" title="Edit" aria-label="Edit <?= e($r['name']) ?>"><i class="fa-solid fa-pen"></i></button>
              <button class="icon-btn" data-post="<?= e(url('qr/toggle')) ?>" data-params='<?= e(json_encode(['id' => $r['id']])) ?>' title="<?= $r['is_active'] ? 'Pause' : 'Activate' ?>" aria-label="<?= $r['is_active'] ? 'Pause' : 'Activate' ?> <?= e($r['name']) ?>"><i class="fa-solid <?= $r['is_active'] ? 'fa-pause' : 'fa-play' ?>"></i></button>
              <?php endif; ?>
            </div>
          </td>
        </tr>
      <?php endforeach; ?>
      </tbody>
    </table>
  </div>
  <?php endif; ?>
</div>
