/**
 * Reference lists for Indian GST documents. They change rarely but they do change: review them
 * with the accountant when GST notifications are issued (see docs/platform/GST_COMPLIANCE.md).
 */
import { z } from 'zod';

/** GST state and union territory codes (first two digits of a GSTIN). */
export const GST_STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
};

/** "27" → "27-Maharashtra", the form GST documents use for the place of supply. */
export function stateLabel(code: string | null | undefined): string {
  if (!code) return '';
  const name = GST_STATES[code];
  return name ? `${code}-${name}` : code;
}

/** Unique Quantity Codes accepted by the GST portal (GSTR-1 HSN summary). */
export const UQC_UNITS: Record<string, string> = {
  BAG: 'Bags',
  BAL: 'Bale',
  BDL: 'Bundles',
  BKL: 'Buckles',
  BOU: 'Billion of units',
  BOX: 'Box',
  BTL: 'Bottles',
  BUN: 'Bunches',
  CAN: 'Cans',
  CBM: 'Cubic metres',
  CCM: 'Cubic centimetres',
  CMS: 'Centimetres',
  CTN: 'Cartons',
  DOZ: 'Dozens',
  DRM: 'Drums',
  GGK: 'Great gross',
  GMS: 'Grammes',
  GRS: 'Gross',
  GYD: 'Gross yards',
  KGS: 'Kilograms',
  KLR: 'Kilolitre',
  KME: 'Kilometre',
  LTR: 'Litres',
  MLT: 'Millilitre',
  MTR: 'Metres',
  MTS: 'Metric ton',
  NOS: 'Numbers',
  OTH: 'Others',
  PAC: 'Packs',
  PCS: 'Pieces',
  PRS: 'Pairs',
  QTL: 'Quintal',
  ROL: 'Rolls',
  SET: 'Sets',
  SQF: 'Square feet',
  SQM: 'Square metres',
  SQY: 'Square yards',
  TBS: 'Tablets',
  TGM: 'Ten gross',
  THD: 'Thousands',
  TON: 'Tonnes',
  TUB: 'Tubes',
  UGS: 'US gallons',
  UNT: 'Units',
  YDS: 'Yards',
};

export const uqcUnit = z
  .string()
  .trim()
  .toUpperCase()
  .refine((value) => value in UQC_UNITS, 'must be a GST unit code (UQC) such as NOS, PCS, KGS or SET');

/** GST rates in force (percent). Compensation cess is separate. */
export const GST_RATES = [
  '0',
  '0.1',
  '0.25',
  '1',
  '1.5',
  '3',
  '5',
  '6',
  '7.5',
  '12',
  '18',
  '28',
  '40',
] as const;

/** True when the decimal string equals one of the notified GST rates ("18.00" counts as 18). */
export function isGstRate(value: string): boolean {
  const normalised = value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value;
  return (GST_RATES as readonly string[]).includes(normalised.replace(/^0+(?=\d)/, ''));
}

export const GST_RATE_MESSAGE = `must be a GST rate: ${GST_RATES.join(', ')} percent`;
