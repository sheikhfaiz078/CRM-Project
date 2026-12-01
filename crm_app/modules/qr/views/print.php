<section class="qr-poster">
  <img src="<?= e(base_path()) ?>/assets/images/avon-fitness-logo.png" alt="Avon Fitness" class="public-logo" width="600" height="284">
  <p class="brand-kicker">Avon Fitness Maharashtra</p>
  <h1 class="public-title"><?= e($qr['headline'] ?: 'Get a quote from Avon Fitness') ?></h1>
  <div class="qr-box" id="qrBox" role="img" aria-label="QR code for <?= e($link) ?>"></div>
  <p class="qr-cta">Scan with your phone camera</p>
  <p class="qr-link"><?= e($link) ?></p>
  <div class="no-print d-flex gap-2 justify-content-center mt-3">
    <button type="button" class="btn btn-primary" onclick="window.print()"><i class="fa-solid fa-print"></i> Print</button>
    <a class="btn btn-light" id="qrDownload" download="avon-qr-<?= e($qr['code']) ?>.gif"><i class="fa-solid fa-download"></i> Download image</a>
  </div>
</section>
<script src="https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js" crossorigin="anonymous"></script>
<script>
(function () {
  var qr = qrcode(0, 'M');
  qr.addData(<?= json_encode($link) ?>);
  qr.make();
  document.getElementById('qrBox').innerHTML = qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
  document.getElementById('qrDownload').href = qr.createDataURL(12, 4);
})();
</script>
