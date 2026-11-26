<?php
declare(strict_types=1);

/** Fixed option lists used across forms, filters and validation. */
function lists(string $name): array
{
    static $l = null;
    if ($l === null) {
        $l = [
            'customer_category' => array_combine($c = ['Individual Buyer', 'Gym Owner', 'Fitness Studio', 'Commercial Gym', 'Hotel', 'Resort', 'Corporate Gym', 'Residential Society', 'School / College', 'Sports Club', 'Personal Trainer', 'Distributor', 'Dealer', 'Other'], $c),
            'gym_type' => array_combine($c = ['Commercial Gym', 'Home Gym', 'Functional / CrossFit Box', 'Boutique Studio', 'Hotel Gym', 'Corporate Gym', 'Society / Clubhouse Gym', 'School / College Gym', 'Physio / Rehab Centre', 'Other'], $c),
            'business_size' => array_combine($c = ['Under 1,000 sq ft', '1,000 - 2,500 sq ft', '2,500 - 5,000 sq ft', '5,000 - 10,000 sq ft', '10,000+ sq ft'], $c),
            'purchase_timeline' => array_combine($c = ['Immediate', 'Within 1 month', '1 - 3 months', '3 - 6 months', '6+ months', 'Just exploring'], $c),
            'marketing_channel' => array_combine($c = ['Paid Social', 'Paid Search', 'Organic Search', 'Organic Social', 'Marketplace', 'Referral', 'Direct', 'Email', 'Offline / Events', 'Other'], $c),
            'platform' => array_combine($c = ['Facebook', 'Instagram', 'Google', 'YouTube', 'WhatsApp', 'IndiaMART', 'TradeIndia', 'Justdial', 'Website', 'Other'], $c),
            'campaign_platform' => array_combine($c = ['Meta Ads', 'Google Ads', 'Instagram', 'Facebook', 'WhatsApp', 'Website', 'IndiaMART', 'TradeIndia', 'Referral', 'Other'], $c),
            'project_type' => ['new' => 'New gym', 'existing' => 'Existing gym', 'upgrade' => 'Upgrade / expansion'],
            'customer_type' => ['B2B' => 'B2B (business)', 'B2C' => 'B2C (individual)'],
            'priority' => ['low' => 'Low', 'medium' => 'Medium', 'high' => 'High', 'hot' => 'Hot'],
            'task_priority' => ['low' => 'Low', 'medium' => 'Medium', 'high' => 'High', 'urgent' => 'Urgent'],
            'followup_type' => ['call' => 'Phone call', 'whatsapp' => 'WhatsApp', 'email' => 'Email', 'demo' => 'Product demo', 'meeting' => 'Meeting', 'site_visit' => 'Site visit'],
            'followup_outcome' => array_combine($c = ['Connected - interested', 'Connected - call back later', 'Connected - not interested', 'No answer', 'Switched off / busy', 'Demo done', 'Quotation discussed', 'Meeting done', 'Other'], $c),
            'quote_status' => ['draft' => 'Draft', 'sent' => 'Sent', 'viewed' => 'Viewed', 'negotiation' => 'Under Negotiation', 'pending_approval' => 'Pending Approval', 'approved' => 'Approved', 'rejected' => 'Rejected', 'expired' => 'Expired', 'converted' => 'Converted to Order'],
            'order_status' => ['received' => 'Order Received', 'advance_pending' => 'Advance Payment Pending', 'advance_received' => 'Advance Received', 'processing' => 'Processing', 'packed' => 'Packed', 'dispatched' => 'Dispatched', 'in_transit' => 'In Transit', 'delivered' => 'Delivered', 'installation_pending' => 'Installation Pending', 'installation_completed' => 'Installation Completed', 'closed' => 'Closed', 'cancelled' => 'Cancelled'],
            'invoice_status' => ['pending' => 'Pending', 'partially_paid' => 'Partially Paid', 'paid' => 'Paid', 'overdue' => 'Overdue', 'refunded' => 'Refunded', 'cancelled' => 'Cancelled'],
            'payment_method' => ['upi' => 'UPI', 'bank_transfer' => 'Bank Transfer', 'neft' => 'NEFT', 'rtgs' => 'RTGS', 'imps' => 'IMPS', 'cash' => 'Cash', 'cheque' => 'Cheque', 'gateway' => 'Payment Gateway', 'other' => 'Other'],
            'payment_type' => ['advance' => 'Advance', 'partial' => 'Partial', 'full' => 'Full', 'refund' => 'Refund'],
            'task_status' => ['open' => 'Open', 'in_progress' => 'In Progress', 'done' => 'Done', 'cancelled' => 'Cancelled'],
            'followup_status' => ['pending' => 'Pending', 'completed' => 'Completed', 'rescheduled' => 'Rescheduled', 'cancelled' => 'Cancelled'],
            'service_status' => ['new' => 'New Request', 'assigned' => 'Assigned', 'scheduled' => 'Scheduled', 'in_progress' => 'In Progress', 'completed' => 'Completed', 'on_hold' => 'On Hold', 'cancelled' => 'Cancelled'],
            'service_type' => ['repair' => 'Repair', 'maintenance' => 'Preventive maintenance', 'warranty' => 'Warranty claim', 'installation' => 'Installation', 'relocation' => 'Relocation', 'other' => 'Other'],
            'install_status' => ['pending' => 'Pending', 'scheduled' => 'Scheduled', 'in_progress' => 'In Progress', 'completed' => 'Completed', 'on_hold' => 'On Hold', 'cancelled' => 'Cancelled'],
            'delivery_status' => ['scheduled' => 'Scheduled', 'dispatched' => 'Dispatched', 'in_transit' => 'In Transit', 'delivered' => 'Delivered', 'failed' => 'Failed', 'cancelled' => 'Cancelled'],
            'campaign_status' => ['planned' => 'Planned', 'active' => 'Active', 'paused' => 'Paused', 'completed' => 'Completed'],
            'product_status' => ['active' => 'Active', 'inactive' => 'Inactive', 'discontinued' => 'Discontinued'],
            'gst_rate' => ['0' => '0%', '5' => '5%', '12' => '12%', '18' => '18%', '28' => '28%'],
            'unit' => array_combine($c = ['Nos', 'Pcs', 'Set', 'Pair', 'Kg', 'Sq ft', 'Mtr', 'Box', 'Lot', 'Job'], $c),
            'movement_type' => ['opening' => 'Opening stock', 'purchase_in' => 'Purchase in', 'adjust_in' => 'Adjustment (+)', 'adjust_out' => 'Adjustment (-)', 'reserve' => 'Reserved for order', 'unreserve' => 'Reservation released', 'dispatch' => 'Dispatched (sold)', 'return_in' => 'Returned to stock', 'damage' => 'Marked damaged', 'damage_writeoff' => 'Damaged written off', 'damage_repair' => 'Repaired to stock', 'transfer_in' => 'Transfer in', 'transfer_out' => 'Transfer out'],
            'wa_category' => ['general' => 'General', 'followup' => 'Follow-up', 'quotation' => 'Quotation', 'payment' => 'Payment reminder', 'order' => 'Order update'],
            'wa_status' => ['prepared' => 'Prepared', 'opened' => 'Opened in WhatsApp', 'queued' => 'Queued', 'sent' => 'Sent', 'delivered' => 'Delivered', 'read' => 'Read', 'failed' => 'Failed'],
            'notification_types' => [
                'lead_assigned' => 'New lead assigned', 'lead_reassigned' => 'Lead reassigned', 'followup_due' => 'Follow-up due',
                'followup_overdue' => 'Overdue follow-up', 'quotation_new' => 'New quotation', 'quotation_approval' => 'Quotation awaiting approval',
                'quotation_approved' => 'Quotation approved', 'order_confirmed' => 'Order confirmed', 'payment_received' => 'Payment received',
                'payment_overdue' => 'Payment overdue', 'low_inventory' => 'Low inventory', 'service_request' => 'New service request', 'task_assigned' => 'Task assigned',
            ],
        ];
    }
    return $l[$name] ?? [];
}

/** [label, tone] for status badges. Tones map to theme colours in CSS. */
function status_meta(string $group, string $value): array
{
    $tones = [
        'quote_status' => ['draft' => 'neutral', 'sent' => 'info', 'viewed' => 'accent', 'negotiation' => 'warning', 'pending_approval' => 'warning', 'approved' => 'success', 'rejected' => 'danger', 'expired' => 'muted', 'converted' => 'success'],
        'order_status' => ['received' => 'info', 'advance_pending' => 'warning', 'advance_received' => 'accent', 'processing' => 'accent', 'packed' => 'accent', 'dispatched' => 'info', 'in_transit' => 'info', 'delivered' => 'success', 'installation_pending' => 'warning', 'installation_completed' => 'success', 'closed' => 'muted', 'cancelled' => 'danger'],
        'invoice_status' => ['pending' => 'warning', 'partially_paid' => 'accent', 'paid' => 'success', 'overdue' => 'danger', 'refunded' => 'muted', 'cancelled' => 'muted'],
        'priority' => ['low' => 'muted', 'medium' => 'info', 'high' => 'warning', 'hot' => 'danger'],
        'task_priority' => ['low' => 'muted', 'medium' => 'info', 'high' => 'warning', 'urgent' => 'danger'],
        'task_status' => ['open' => 'info', 'in_progress' => 'accent', 'done' => 'success', 'cancelled' => 'muted'],
        'followup_status' => ['pending' => 'warning', 'completed' => 'success', 'rescheduled' => 'muted', 'cancelled' => 'muted'],
        'service_status' => ['new' => 'info', 'assigned' => 'accent', 'scheduled' => 'accent', 'in_progress' => 'warning', 'completed' => 'success', 'on_hold' => 'muted', 'cancelled' => 'danger'],
        'install_status' => ['pending' => 'warning', 'scheduled' => 'accent', 'in_progress' => 'info', 'completed' => 'success', 'on_hold' => 'muted', 'cancelled' => 'danger'],
        'delivery_status' => ['scheduled' => 'accent', 'dispatched' => 'info', 'in_transit' => 'info', 'delivered' => 'success', 'failed' => 'danger', 'cancelled' => 'muted'],
        'campaign_status' => ['planned' => 'muted', 'active' => 'success', 'paused' => 'warning', 'completed' => 'neutral'],
        'product_status' => ['active' => 'success', 'inactive' => 'muted', 'discontinued' => 'danger'],
        'payment_type' => ['advance' => 'accent', 'partial' => 'info', 'full' => 'success', 'refund' => 'danger'],
        'wa_status' => ['prepared' => 'muted', 'opened' => 'neutral', 'queued' => 'info', 'sent' => 'info', 'delivered' => 'success', 'read' => 'success', 'failed' => 'danger'],
        'active' => ['1' => 'success', '0' => 'muted'],
    ];
    $labels = lists($group);
    if ($group === 'active') {
        $labels = ['1' => 'Active', '0' => 'Inactive'];
    }
    $label = $labels[$value] ?? ucwords(str_replace('_', ' ', $value));
    $tone = $tones[$group][$value] ?? 'neutral';
    return [$label, $tone];
}

/** GST state codes (as used in GSTIN prefixes). */
function indian_states(): array
{
    return [
        '01' => 'Jammu and Kashmir', '02' => 'Himachal Pradesh', '03' => 'Punjab', '04' => 'Chandigarh', '05' => 'Uttarakhand',
        '06' => 'Haryana', '07' => 'Delhi', '08' => 'Rajasthan', '09' => 'Uttar Pradesh', '10' => 'Bihar', '11' => 'Sikkim',
        '12' => 'Arunachal Pradesh', '13' => 'Nagaland', '14' => 'Manipur', '15' => 'Mizoram', '16' => 'Tripura', '17' => 'Meghalaya',
        '18' => 'Assam', '19' => 'West Bengal', '20' => 'Jharkhand', '21' => 'Odisha', '22' => 'Chhattisgarh', '23' => 'Madhya Pradesh',
        '24' => 'Gujarat', '26' => 'Dadra and Nagar Haveli and Daman and Diu', '27' => 'Maharashtra', '29' => 'Karnataka', '30' => 'Goa',
        '31' => 'Lakshadweep', '32' => 'Kerala', '33' => 'Tamil Nadu', '34' => 'Puducherry', '35' => 'Andaman and Nicobar Islands',
        '36' => 'Telangana', '37' => 'Andhra Pradesh', '38' => 'Ladakh', '97' => 'Other Territory', '96' => 'Outside India (Export)',
    ];
}

/** ['27' => '27 – Maharashtra', ...] for selects (keys always two-digit strings). */
function state_options(): array
{
    $o = [];
    foreach (indian_states() as $k => $n) {
        $code = str_pad((string)$k, 2, '0', STR_PAD_LEFT);
        $o[$code] = $code . ' – ' . $n;
    }
    return $o;
}

function state_code_from_name(?string $name): ?string
{
    if (!$name) {
        return null;
    }
    $n = strtolower(trim($name));
    foreach (indian_states() as $code => $s) {
        if (strtolower($s) === $n) {
            return (string)$code;
        }
    }
    return null;
}
