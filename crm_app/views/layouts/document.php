<?php
/** Printable A4 document layout (quotations, orders, invoices, receipts). */
$docTitle = $title ?? 'Document';
$fileName = preg_replace('/[^A-Za-z0-9_-]+/', '-', (string)($filename ?? $docTitle));
?><!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title><?= e($docTitle) ?></title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600&family=Manrope:wght@400;500;600;700&display=swap" rel="stylesheet">
<link href="<?= e(asset('css/document.css')) ?>" rel="stylesheet">
</head>
<body>
<?php if (empty($public)): ?>
<div class="doc-toolbar no-print">
  <a href="javascript:history.back()" class="tb-btn">&larr; Back</a>
  <span class="tb-title"><?= e($docTitle) ?></span>
  <button type="button" class="tb-btn" onclick="window.print()">Print</button>
  <button type="button" class="tb-btn primary" id="pdfBtn" data-file="<?= e($fileName) ?>">Download PDF</button>
</div>
<?php else: ?>
<div class="doc-toolbar no-print">
  <span class="tb-title"><?= e($docTitle) ?></span>
  <button type="button" class="tb-btn" onclick="window.print()">Print</button>
  <button type="button" class="tb-btn primary" id="pdfBtn" data-file="<?= e($fileName) ?>">Download PDF</button>
</div>
<?php endif; ?>
<div class="doc-stage">
  <article class="doc" id="doc"><?= $content ?></article>
</div>
<script src="https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js" crossorigin="anonymous"></script>
<script>
document.getElementById('pdfBtn')?.addEventListener('click', function () {
  var btn = this; btn.disabled = true; btn.textContent = 'Preparing…';
  html2pdf().set({
    margin: [8, 8, 10, 8], filename: btn.dataset.file + '.pdf',
    image: { type: 'jpeg', quality: 0.95 }, html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
    jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }, pagebreak: { mode: ['css', 'legacy'], avoid: ['tr', '.keep'] }
  }).from(document.getElementById('doc')).save().then(function () { btn.disabled = false; btn.textContent = 'Download PDF'; })
    .catch(function () { btn.disabled = false; btn.textContent = 'Download PDF'; window.print(); });
});
</script>
</body>
</html>
