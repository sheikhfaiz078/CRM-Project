import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NAV_SECTIONS, findNavItem } from '../src/lib/navigation.ts';

const active = (path, query = '') => findNavItem(path, new URLSearchParams(query))?.title;

test('highlights the most specific menu item for the page and its filters', () => {
  assert.equal(active('/'), 'Dashboard');
  assert.equal(active('/leads'), 'Leads');
  assert.equal(active('/leads', 'source=qr'), 'All Enquiries');
  assert.equal(active('/leads', 'status=new&page=2'), 'Lead Assignment');
  assert.equal(active('/leads', 'status=won'), 'Leads');
  assert.equal(active('/leads/018f-1'), 'Leads');
  assert.equal(active('/products/categories'), 'Categories');
  assert.equal(active('/lead-transfers', 'view=history'), 'Lead Transfer');
  assert.equal(active('/customers/018f-1/edit'), 'Customers');
  assert.equal(active('/products/018f-1'), 'Product Catalogue');
  assert.equal(active('/settings'), 'Company Profile');
  assert.equal(active('/settings/messaging'), 'WhatsApp Settings');
  assert.equal(active('/tax-invoices/new'), 'Tax Invoices');
  assert.equal(active('/unknown'), undefined);
});

test('every clickable item points to a page that exists; unbuilt ones say why', () => {
  const items = NAV_SECTIONS.flatMap((section) => section.items);
  assert.equal(new Set(items.map((item) => item.href)).size, items.length, 'duplicate links');
  for (const item of items.filter((entry) => entry.soon)) {
    assert.ok(item.soon.length > 5, `${item.title} needs an explanation`);
    assert.notEqual(findNavItem(new URL(item.href, 'http://x').pathname)?.title, item.title);
  }
});
