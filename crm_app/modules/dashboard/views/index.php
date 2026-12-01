<?php
$L = $kpi['leads'];
$rangeQ = ['created_from' => $from, 'created_to' => $to];
$hour = (int)date('G');
$greet = $hour < 12 ? 'Good morning' : ($hour < 17 ? 'Good afternoon' : 'Good evening');
?>
<div class="page-head">
  <div>
    <p class="eyebrow mb-1"><?= e(date('l, d F Y')) ?></p>
    <h1 class="page-title"><?= e($greet) ?>, <?= e(explode(' ', Auth::user()['name'])[0]) ?></h1>
    <p class="page-sub">Showing <?= e(fdate($from)) ?> – <?= e(fdate($to)) ?><?= Auth::can('leads.view_all') ? '' : ' · your records only' ?></p>
  </div>
  <form class="page-actions" method="get" id="rangeForm">
    <?php if (!config('pretty_urls', true)): ?><input type="hidden" name="r" value="dashboard"><?php endif; ?>
    <select name="range" class="form-select form-select-sm w-auto" id="rangeSelect" aria-label="Date range">
      <?= options(DashboardController::RANGES, $key) ?>
    </select>
    <span class="d-flex gap-2 align-items-center" id="customRange" <?= $key === 'custom' ? '' : 'hidden' ?>>
      <input type="date" name="from" value="<?= e($from) ?>" class="form-control form-control-sm" aria-label="From date">
      <input type="date" name="to" value="<?= e($to) ?>" class="form-control form-control-sm" aria-label="To date">
      <button class="btn btn-sm btn-primary" type="submit">Apply</button>
    </span>
  </form>
</div>
<?php if (!empty($focus)) { include __DIR__ . '/_focus.php'; } ?>

<?php if ($overdueCount > 0): ?>
<div class="alert alert-danger d-flex align-items-center justify-content-between gap-3 fade-in" role="alert">
  <span><i class="fa-solid fa-clock-rotate-left me-2"></i><strong><?= (int)$overdueCount ?> overdue follow-up<?= $overdueCount > 1 ? 's' : '' ?></strong> need attention. Missed follow-ups stay open until someone records the outcome.</span>
  <a href="<?= e(url('followups', ['tab' => 'overdue'])) ?>" class="btn btn-sm btn-danger">Review now</a>
</div>
<?php endif; ?>

<section class="kpi-grid section-gap" aria-label="Key figures">
  <a class="kpi feature" href="<?= e(url('leads', $rangeQ)) ?>"><div class="kpi-label"><i class="fa-solid fa-user-plus"></i>Total leads</div><div class="kpi-value"><?= num($L['total']) ?></div><div class="kpi-hint">Created in this period</div></a>
  <a class="kpi tone-info" href="<?= e(url('leads', $rangeQ + ['status' => 'new'])) ?>"><div class="kpi-label"><i class="fa-solid fa-star"></i>New leads</div><div class="kpi-value"><?= num($L['new_leads']) ?></div><div class="kpi-hint">Not yet contacted</div></a>
  <a class="kpi" href="<?= e(url('leads', $rangeQ + ['status_group' => 'contacted'])) ?>"><div class="kpi-label"><i class="fa-solid fa-phone"></i>Contacted</div><div class="kpi-value"><?= num($L['contacted']) ?></div><div class="kpi-hint">Attempted or reached</div></a>
  <a class="kpi" href="<?= e(url('leads', $rangeQ + ['status' => 'interested'])) ?>"><div class="kpi-label"><i class="fa-solid fa-hand-pointer"></i>Interested</div><div class="kpi-value"><?= num($L['interested']) ?></div><div class="kpi-hint">Showed buying interest</div></a>
  <a class="kpi tone-warning" href="<?= e(url('leads', $rangeQ + ['status_group' => 'qualified'])) ?>"><div class="kpi-label"><i class="fa-solid fa-filter"></i>Qualified</div><div class="kpi-value"><?= num($L['qualified']) ?></div><div class="kpi-hint">Requirement to negotiation</div></a>
  <a class="kpi tone-success" href="<?= e(url('leads', $rangeQ + ['status_group' => 'converted'])) ?>"><div class="kpi-label"><i class="fa-solid fa-handshake"></i>Converted</div><div class="kpi-value"><?= num($L['converted']) ?></div><div class="kpi-hint"><?= $L['total'] ? round($L['converted'] / $L['total'] * 100, 1) : 0 ?>% conversion</div></a>
  <a class="kpi tone-danger" href="<?= e(url('leads', $rangeQ + ['status' => 'lost'])) ?>"><div class="kpi-label"><i class="fa-solid fa-circle-xmark"></i>Lost</div><div class="kpi-value"><?= num($L['lost']) ?></div><div class="kpi-hint">With recorded reason</div></a>
  <a class="kpi" href="<?= e(url('customers')) ?>"><div class="kpi-label"><i class="fa-solid fa-building-user"></i>Total customers</div><div class="kpi-value"><?= num($kpi['customers']) ?></div><div class="kpi-hint">+<?= num($kpi['new_customers']) ?> this period</div></a>
  <a class="kpi" href="<?= e(url('quotations', ['from' => $from, 'to' => $to])) ?>"><div class="kpi-label"><i class="fa-solid fa-file-invoice"></i>Quotations</div><div class="kpi-value"><?= num($kpi['quotations']) ?></div><div class="kpi-hint">Issued this period</div></a>
  <a class="kpi tone-warning" href="<?= e(url('quotations', ['status' => 'open'])) ?>"><div class="kpi-label"><i class="fa-solid fa-hourglass-half"></i>Pending quotations</div><div class="kpi-value"><?= num($kpi['quotations_pending']) ?></div><div class="kpi-hint">Draft to approved, not ordered</div></a>
  <a class="kpi tone-success" href="<?= e(url('orders', ['from' => $from, 'to' => $to])) ?>"><div class="kpi-label"><i class="fa-solid fa-box"></i>Confirmed orders</div><div class="kpi-value"><?= num($kpi['orders']) ?></div><div class="kpi-hint">Excluding cancelled</div></a>
  <div class="kpi feature"><div class="kpi-label"><i class="fa-solid fa-indian-rupee-sign"></i>Total revenue</div><div class="kpi-value" title="<?= e(inr($kpi['revenue'])) ?>"><?= e(inr_short($kpi['revenue'])) ?></div><div class="kpi-hint">Orders booked · <?= e(inr_short($kpi['collected'])) ?> collected</div></div>
  <a class="kpi tone-warning" href="<?= e(url('payments/outstanding')) ?>"><div class="kpi-label"><i class="fa-solid fa-receipt"></i>Pending payments</div><div class="kpi-value"><?= num($kpi['payments_pending']) ?></div><div class="kpi-hint">Orders with a balance</div></a>
  <a class="kpi tone-danger" href="<?= e(url('payments/outstanding')) ?>"><div class="kpi-label"><i class="fa-solid fa-scale-unbalanced"></i>Outstanding</div><div class="kpi-value" title="<?= e(inr($kpi['outstanding'])) ?>"><?= e(inr_short($kpi['outstanding'])) ?></div><div class="kpi-hint">All open orders</div></a>
</section>

<div class="row g-4 section-gap">
  <div class="col-xl-8">
    <div class="card h-100">
      <div class="card-header"><div><h6>Lead generation &amp; conversion</h6><span class="sub">New leads, conversions and losses over the selected period</span></div></div>
      <div class="card-body"><div class="chart-box lg"><canvas id="chLeadTrend" aria-label="Lead generation and conversion trend"></canvas></div></div>
    </div>
  </div>
  <div class="col-xl-4">
    <div class="card h-100">
      <div class="card-header"><div><h6>Lead sources</h6><span class="sub">Where this period's leads came from</span></div></div>
      <div class="card-body"><div class="chart-box lg"><canvas id="chSources" aria-label="Lead sources"></canvas></div></div>
    </div>
  </div>
</div>

<div class="row g-4 section-gap">
  <div class="col-lg-6 order-lg-1">
    <div class="card h-100">
      <div class="card-header">
        <div><h6>Follow-ups due</h6><span class="sub">Overdue and today</span></div>
        <a href="<?= e(url('followups')) ?>" class="btn btn-sm btn-light">All follow-ups</a>
      </div>
      <?php if (!$followups): ?>
        <?= empty_state('Nothing due', 'No overdue or due-today follow-ups. Nicely done.', 'fa-regular fa-calendar-check') ?>
      <?php else: ?>
      <ul class="list-rows">
        <?php foreach ($followups as $f):
            $name = $f['lead_name'] ?: $f['customer_name'];
            $phone = $f['lead_mobile'] ?: $f['customer_mobile'];
            $overdue = strtotime($f['scheduled_at']) < time(); ?>
        <li>
          <span class="avatar avatar-0"><i class="<?= e(followup_icon($f['followup_type'])) ?>"></i></span>
          <div class="lr-main">
            <a class="lr-title" href="<?= e($f['lead_id'] ? url('leads/view', ['id' => $f['lead_id']]) : url('customers/view', ['id' => $f['customer_id']])) ?>"><?= e($name) ?></a>
            <span class="lr-sub"><?= e(lists('followup_type')[$f['followup_type']] ?? '') ?><?= $f['purpose'] ? ' · ' . e(str_limit($f['purpose'], 50)) : '' ?><?= Auth::can('followups.view_all') ? ' · ' . e($f['assignee'] ?? 'Unassigned') : '' ?></span>
          </div>
          <span class="when <?= $overdue ? 'overdue' : 'today' ?>"><?= $overdue ? 'Overdue · ' : '' ?><?= e(date('d M, h:i A', strtotime($f['scheduled_at']))) ?></span>
          <?php if ($phone): ?><a class="icon-btn" href="tel:<?= e($phone) ?>" title="Call"><i class="fa-solid fa-phone"></i></a><?php endif; ?>
          <button class="icon-btn" data-modal="<?= e(url('followups/complete', ['id' => $f['id']])) ?>" title="Record outcome"><i class="fa-solid fa-check"></i></button>
        </li>
        <?php endforeach; ?>
      </ul>
      <?php endif; ?>
    </div>
  </div>
  <div class="col-lg-6 order-lg-2">
    <div class="card h-100">
      <div class="card-header"><div><h6>Upcoming tasks</h6><span class="sub">Open and in progress</span></div><a href="<?= e(url('tasks')) ?>" class="btn btn-sm btn-light">All tasks</a></div>
      <?php if (!$tasks): ?>
        <?= empty_state('No open tasks', 'Tasks you create or are assigned appear here.', 'fa-solid fa-list-check') ?>
      <?php else: ?>
      <ul class="list-rows">
        <?php foreach ($tasks as $t): $late = $t['due_at'] && strtotime($t['due_at']) < time(); ?>
        <li>
          <button class="icon-btn" data-post="<?= e(url('tasks/status')) ?>" data-params='<?= e(json_encode(['id' => $t['id'], 'status' => 'done'])) ?>' title="Mark done"><i class="fa-regular fa-circle"></i></button>
          <div class="lr-main"><span class="lr-title"><?= e($t['title']) ?></span><span class="lr-sub"><?= badge('task_priority', $t['priority']) ?> <?= e($t['assignee'] ?? '') ?></span></div>
          <span class="when <?= $late ? 'overdue' : '' ?>"><?= $t['due_at'] ? e(date('d M, h:i A', strtotime($t['due_at']))) : 'No due date' ?></span>
        </li>
        <?php endforeach; ?>
      </ul>
      <?php endif; ?>
    </div>
  </div>
</div>

<div class="row g-4 section-gap">
  <div class="col-xl-8">
    <div class="card h-100">
      <div class="card-header"><div><h6>Monthly sales revenue</h6><span class="sub">Orders booked vs. payments collected, last 12 months</span></div></div>
      <div class="card-body"><div class="chart-box"><canvas id="chRevenue" aria-label="Monthly sales revenue"></canvas></div></div>
    </div>
  </div>
  <div class="col-xl-4">
    <div class="card h-100">
      <div class="card-header"><div><h6>Order status</h6><span class="sub">Orders created in this period</span></div></div>
      <div class="card-body"><div class="chart-box"><canvas id="chOrderStatus" aria-label="Order status distribution"></canvas></div></div>
    </div>
  </div>
</div>

<div class="row g-4 section-gap">
  <div class="col-xl-6">
    <div class="card h-100">
      <div class="card-header"><div><h6>Sales executive performance</h6><span class="sub">Leads assigned and order value in this period</span></div></div>
      <div class="card-body"><div class="chart-box"><canvas id="chExecs" aria-label="Sales executive performance"></canvas></div></div>
    </div>
  </div>
  <div class="col-xl-6">
    <div class="card h-100">
      <div class="card-header"><div><h6>Payment collection</h6><span class="sub">Invoiced vs. collected per month</span></div></div>
      <div class="card-body"><div class="chart-box"><canvas id="chCollection" aria-label="Payment collection analysis"></canvas></div></div>
    </div>
  </div>
</div>

<div class="row g-4 section-gap">
  <div class="col-xl-6">
    <div class="card h-100">
      <div class="card-header"><div><h6>Campaign performance</h6><span class="sub">Leads and spend per campaign in this period</span></div><?php if (Auth::can('campaigns.view')): ?><a href="<?= e(url('campaigns')) ?>" class="btn btn-sm btn-light">Campaigns</a><?php endif; ?></div>
      <div class="card-body"><div class="chart-box"><canvas id="chCampaigns" aria-label="Campaign performance"></canvas></div></div>
    </div>
  </div>
  <div class="col-xl-6">
    <div class="card h-100">
      <div class="card-header"><div><h6>Sales by product category</h6><span class="sub">Taxable value of products ordered</span></div></div>
      <div class="card-body"><div class="chart-box"><canvas id="chCategories" aria-label="Product category sales"></canvas></div></div>
    </div>
  </div>
</div>

<div class="row g-4">
  <div class="col-xl-4">
    <div class="card h-100">
      <div class="card-header"><h6>Recent activity</h6></div>
      <div class="card-body">
        <?php if (!$activity): ?><?= empty_state('No activity yet', 'Lead updates appear here as your team works.', 'fa-solid fa-wave-square') ?>
        <?php else: ?>
        <ul class="timeline">
          <?php foreach ($activity as $a): ?>
          <li>
            <span class="tl-icon"><i class="fa-solid <?= e(activity_icon($a['activity_type'])) ?>"></i></span>
            <div class="tl-body"><a href="<?= e(url('leads/view', ['id' => $a['lead_id']])) ?>" class="fw-600"><?= e($a['lead_name']) ?></a> · <?= e(str_limit($a['description'], 110)) ?></div>
            <div class="tl-meta"><?= e($a['user_name'] ?? 'System') ?> · <?= e(time_ago($a['created_at'])) ?></div>
          </li>
          <?php endforeach; ?>
        </ul>
        <?php endif; ?>
      </div>
    </div>
  </div>
  <div class="col-xl-4">
    <div class="card h-100">
      <div class="card-header"><h6>Recent orders</h6><?php if (Auth::can('orders.view')): ?><a href="<?= e(url('orders')) ?>" class="btn btn-sm btn-light">All orders</a><?php endif; ?></div>
      <?php if (!$orders): ?><?= empty_state('No orders yet', 'Approved quotations converted to orders appear here.', 'fa-solid fa-box') ?>
      <?php else: ?>
      <ul class="list-rows">
        <?php foreach ($orders as $o): ?>
        <li>
          <div class="lr-main"><a class="lr-title" href="<?= e(url('orders/view', ['id' => $o['id']])) ?>"><?= e($o['order_number']) ?> · <?= e($o['bill_name']) ?></a><span class="lr-sub"><?= e(inr($o['grand_total'])) ?><?= (float)$o['balance_due'] > 0 ? ' · ' . e(inr($o['balance_due'])) . ' due' : '' ?></span></div>
          <?= badge('order_status', $o['status']) ?>
        </li>
        <?php endforeach; ?>
      </ul>
      <?php endif; ?>
    </div>
  </div>
  <div class="col-xl-4">
    <div class="card h-100">
      <div class="card-header"><h6>Quotation updates</h6><?php if (Auth::can('quotations.view')): ?><a href="<?= e(url('quotations')) ?>" class="btn btn-sm btn-light">All quotations</a><?php endif; ?></div>
      <?php if (!$quotes): ?><?= empty_state('No quotations yet', 'Create a quotation from any lead or customer.', 'fa-solid fa-file-invoice') ?>
      <?php else: ?>
      <ul class="list-rows">
        <?php foreach ($quotes as $q): ?>
        <li>
          <div class="lr-main"><a class="lr-title" href="<?= e(url('quotations/view', ['id' => $q['id']])) ?>"><?= e($q['quote_number']) ?> · <?= e($q['bill_name']) ?></a><span class="lr-sub"><?= e(inr($q['grand_total'])) ?> · <?= e(time_ago($q['updated_at'] ?: $q['created_at'])) ?></span></div>
          <?= badge('quote_status', $q['status']) ?>
        </li>
        <?php endforeach; ?>
      </ul>
      <?php endif; ?>
    </div>
  </div>
</div>
