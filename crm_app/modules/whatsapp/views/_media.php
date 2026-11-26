<?php
/**
 * Message content: photos, stickers, video, voice notes, documents, locations and reactions,
 * followed by the text / caption. Used by the inbox and the lead / customer WhatsApp tab.
 * @var array $m whatsapp_messages row
 */
$mt = (string)($m['media_type'] ?? '');
$isFile = in_array($mt, WhatsApp::MEDIA_TYPES, true);
$mediaSrc = $isFile ? url('whatsapp/media', ['id' => (int)$m['id']]) : '';
$defaultText = $isFile ? [WhatsApp::mediaLabel($mt, $m['media_name'] ?? null, false), WhatsApp::mediaLabel($mt, $m['media_name'] ?? null, true)] : [];
$caption = in_array((string)$m['body'], $defaultText, true) ? '' : (string)$m['body'];
if ($mt === 'reaction'):
    $orig = !empty($m['media_id']) ? DB::val('SELECT body FROM whatsapp_messages WHERE provider_message_id = ? LIMIT 1', [$m['media_id']]) : null; ?>
  <div class="wa-reaction" title="Reaction"><?= e((string)$m['body']) ?></div>
  <?php if ($orig !== null): ?><div class="wa-reaction-to">reacted to “<?= e(str_limit((string)$orig, 80)) ?>”</div><?php endif; ?>
<?php else: ?>
  <div class="wa-bubble<?= $isFile ? ' wa-bubble-media' : '' ?>">
    <?php if ($mt === 'image' || $mt === 'sticker'): ?>
      <a href="<?= e($mediaSrc) ?>" target="_blank" rel="noopener" title="Open full size"><img class="wa-media-img<?= $mt === 'sticker' ? ' is-sticker' : '' ?>" src="<?= e($mediaSrc) ?>" alt="<?= $mt === 'sticker' ? 'Sticker' : 'Photo' ?> sent on WhatsApp" loading="lazy"></a>
    <?php elseif ($mt === 'video'): ?>
      <video class="wa-media-img" src="<?= e($mediaSrc) ?>" controls preload="metadata"></video>
    <?php elseif ($mt === 'audio'): ?>
      <audio class="wa-media-audio" src="<?= e($mediaSrc) ?>" controls preload="none"></audio>
      <div><a class="small" href="<?= e(url('whatsapp/media', ['id' => (int)$m['id'], 'dl' => 1])) ?>">Download</a></div>
    <?php elseif ($mt === 'document'): ?>
      <a class="wa-file" href="<?= e($mediaSrc) ?>" target="_blank" rel="noopener"><i class="fa-regular fa-file-lines"></i>
        <span><strong><?= e((string)($m['media_name'] ?: 'Document')) ?></strong><?php if (!empty($m['media_size'])): ?><small class="d-block text-body-secondary"><?= e(number_format((int)$m['media_size'] / 1024, 0)) ?> KB</small><?php endif; ?></span></a>
    <?php elseif ($mt === 'location' && !empty($m['media_name'])): ?>
      <a href="https://www.google.com/maps?q=<?= e(rawurlencode((string)$m['media_name'])) ?>" target="_blank" rel="noopener"><?= e((string)$m['body']) ?> <i class="fa-solid fa-arrow-up-right-from-square small"></i></a>
    <?php endif; ?>
    <?php if (($mt !== 'location' || empty($m['media_name'])) && ($caption !== '' || !$isFile)): ?><?= $isFile ? '<div class="wa-caption">' : '' ?><?= e($caption !== '' ? $caption : (string)$m['body']) ?><?= $isFile ? '</div>' : '' ?><?php endif; ?>
  </div>
<?php endif; ?>
