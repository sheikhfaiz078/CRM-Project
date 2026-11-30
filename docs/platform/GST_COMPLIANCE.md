# GST compliance checklist (quotations, proforma, tax invoices, credit and debit notes)

Status: written 2026-11-28 with the product, quotation, proforma and tax invoice modules (phases 7, 9 and
10). This is an engineering checklist, **not legal
advice**. Before production use, a GST practitioner or chartered accountant must review the items marked
**Review** and confirm the rates, rules and document formats for your business.

The app's own check is at **Settings > GST invoicing checklist** (`GET /api/v1/settings/gst-readiness`).
It covers what the software can verify: GSTIN, address, numbering, HSN codes, signatory and bank details.

## 1. How tax is calculated

| Rule | Implementation | Where |
|---|---|---|
| Decimal arithmetic, never floating point | All amounts are integer paise (`BigInt`); quantities in thousandths; rates in hundredths of a percent. Stored as `NUMERIC(14,2)` | `apps/api/src/modules/billing/gst.ts` |
| Intra-state supply: CGST + SGST | Supplier state = place of supply: each line's tax is split into CGST and SGST at half the rate | `calculateGst`, `calculateAdjustment` |
| Inter-state supply: IGST | Place of supply in another state: IGST at the full rate | same |
| Place of supply | Defaults to the customer's shipping, then billing address state, then the customer's state; can be set per document | `document-builder.ts` |
| Discounts | Line discount, then an overall discount allocated pro rata to product lines; both reduce the taxable value | `gst.ts` |
| Rounding | Each tax amount rounds half up to the paisa; the total optionally to the rupee with a visible round-off line | `gst.ts` |
| Rates | Only notified rates are accepted (0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40); compensation cess separately | `common/gst-reference.ts` **Review** when rates change |
| Units | GST Unique Quantity Codes (UQC) for products | `common/gst-reference.ts` |

Tests: `gst.spec.ts` (engine, notes, rounding, Indian amount in words), `billing.e2e-spec.ts` and
`billing-documents.e2e-spec.ts` (exact amounts through the API, intra and inter-state).

## 2. Tax invoice contents (CGST Rules, rule 46)

| Requirement | Implemented |
|---|---|
| Supplier name, address, GSTIN | Yes, frozen into the invoice when issued (`seller_snapshot`) |
| Consecutive serial number, unique per financial year, max 16 characters (letters, digits, `-`, `/`) | Yes: `INV/26-27/0001`, gapless counter per FY in the issuing transaction; issue fails if the number would exceed 16 characters |
| Date of issue | Yes; cannot be in the future or earlier than the previous invoice of the financial year |
| Recipient name, address, GSTIN (if registered) | Yes (`bill_to_snapshot`); unregistered buyers print "Unregistered" |
| Recipient name, address and state for unregistered buyers above the threshold | Address and state printed when entered. **Review**: make the address mandatory for B2C invoices above the current threshold |
| Ship-to address when different | Yes (`ship_to_snapshot`) |
| HSN code of goods / SAC of services | Yes per line; the checklist warns about products without HSN and about 4-digit HSN codes (6 digits are required above Rs 5 crore turnover) |
| Description, quantity, unit, value, discount, taxable value | Yes |
| Rate and amount of CGST, SGST/UTGST, IGST and cess per line | Yes, printed per line plus an HSN-wise tax summary |
| Place of supply with state name for inter-state supplies | Yes, printed as `27-Maharashtra` on every document |
| Whether tax is payable on reverse charge | Printed as "No". **Not supported**: reverse-charge invoices |
| Signature or digital signature | A signature block with the authorised signatory's name is printed. **Review**: invoices must be signed by hand or digitally; the PDF is not digitally signed |
| Copies: original for recipient, duplicate for transporter, triplicate for supplier (rule 48) | Yes: PDF menu prints each copy with its marking |
| Issued invoices cannot be edited | Yes: a database trigger rejects any change except payment tracking, credit/debit totals, cancellation and e-invoice fields |

## 3. Credit and debit notes (section 34, rule 53)

| Requirement | Implemented |
|---|---|
| Separate document with its own consecutive number per financial year, max 16 characters | Yes: `CN/26-27/0001` and `DN/26-27/0001`, gapless per type and FY |
| Reference to the original invoice number and date | Yes, printed and stored |
| Taxable value, rate and tax per line | Yes; each line adjusts one invoice line at that line's GST rate and the invoice's CGST/SGST or IGST split |
| Cannot credit more than was invoiced | Yes, per line by value and by quantity, and in total |
| Credit note time limit: by 30 November after the end of the financial year of the supply | Yes: rejected with `CREDIT_NOTE_TIME_LIMIT`. **Review**: the limit is also bounded by the date of the annual return, which the CRM cannot know |
| Immutable once issued | Yes: database trigger; only cancellation, which keeps the number |
| Reason | Yes: reason code plus free text |

## 4. Proforma invoices are not tax invoices

- Separate table, separate number series (`PI/26-27/0001`), and the PDF says "PROFORMA INVOICE: This is not
  a tax invoice". Drafts are watermarked.
- Advances recorded against a proforma are applied to the tax invoice created from it.
- **Review**: GST on advances. For services, GST is payable when an advance is received, and a receipt
  voucher (rule 50) is required. The CRM records advances but does **not** issue receipt vouchers or
  compute tax on advances. Confirm the treatment for your supplies with your accountant.

## 5. Not implemented (decide before go-live)

| Item | Why it matters | Status |
|---|---|---|
| E-invoicing (IRN, signed QR code) | Mandatory above the notified turnover threshold (Rs 5 crore aggregate turnover at the time of writing) | Not implemented. The invoice has `irn`, `ack_number`, `ack_date` and `signed_qr` fields ready; an IRP/GSP integration is needed |
| E-way bill | Required for movement of goods above Rs 50,000 in most cases | Not implemented |
| GSTR-1 export (B2B, B2CL, B2CS, HSN summary, credit/debit notes) | Monthly or quarterly return filing | Not implemented; the data needed is stored (UQC units, HSN, place of supply, notes) |
| Exports and SEZ supplies (zero-rated, LUT or with IGST) | Different invoice wording and tax treatment | Not supported |
| Reverse charge supplies | Tax paid by the recipient | Not supported |
| Bill of supply (composition dealers, exempt supplies) | Different document | Not supported |
| Digital signature on PDFs | Rule 46 signature requirement | Not implemented (signature block only) |
| Receipt and refund vouchers (rules 50, 51) | Advances for services, refunds of advances | Not implemented |

## 6. Review checklist for the accountant

1. GSTIN, legal name, address and state in Settings match the registration certificate.
2. Number prefixes (`INV`, `CN`, `DN`) and the financial year start (April) are acceptable; numbering
   restarts at 0001 every financial year.
3. HSN/SAC codes and GST rates of every product are correct, with 6-digit HSN if turnover requires it.
4. The PDF layout contains everything rule 46 requires for your business (sample: issue a test invoice
   and print the three copies).
5. Treatment of advances, discounts after sale (credit notes) and installation/transport charges.
6. Whether e-invoicing and e-way bills apply, and how invoices will be reported in GSTR-1.
