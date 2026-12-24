// In-memory Tables for unit tests and the local demo mode. NOT part of the Office Script.
import type { RowObj, Tables } from './core';

export class MemoryTables implements Tables {
  failAppendsTo: string | null = null;
  constructor(public db: { [table: string]: RowObj[] }) {}
  read(table: string): RowObj[] {
    return (this.db[table] ?? []).map((r) => ({ ...r }));
  }
  append(table: string, rows: RowObj[]): void {
    if (this.failAppendsTo === table) throw new Error(`Simulated write failure on ${table}`);
    (this.db[table] ??= []).push(...rows.map((r) => ({ ...r })));
  }
  updateRow(table: string, index: number, patch: RowObj): void {
    Object.assign(this.db[table][index], patch);
  }
  removeRows(table: string, indexes: number[]): void {
    for (const i of [...indexes].sort((a, b) => b - a)) this.db[table].splice(i, 1);
  }
}

const PRODUCTS: [string, string, string, number, string][] = [
  ['DEMO-BNZ01', 'Silk Bronzer - Warm Glow', 'Character', 55, '8900000000017'],
  ['DEMO-BNZ02', 'Silk Bronzer - Sun Kiss', 'Character', 55, '8900000000024'],
  ['DEMO-BOC01', 'Block Out Concealer - Ivory', 'Character', 45, '8900000000031'],
  ['DEMO-BOC02', 'Block Out Concealer - Beige', 'Character', 45, '8900000000048'],
  ['DEMO-LIP01', 'Velvet Matte Lipstick - Rosewood', 'Character', 35, '8900000000055'],
  ['DEMO-LIP02', 'Velvet Matte Lipstick - Berry', 'Character', 35, '8900000000062'],
  ['DEMO-LIP03', 'Lip Gloss - Crystal', 'Character', 24.99, '8900000000079'],
  ['DEMO-MSC01', 'Volume Mascara - Black', 'Character', 30.01, '8900000000086'],
  ['DEMO-NL01', 'Gel Nail Colour - Nude', 'Character', 15, '8900000000093'],
  ['DEMO-A001', 'Two Way Cake - Natural', 'Forever52', 55, '8900000000116'],
  ['DEMO-FND01', 'HD Liquid Foundation - 102', 'Forever52', 65, '8900000000130'],
  ['DEMO-FND02', 'HD Liquid Foundation - 104', 'Forever52', 65, '8900000000147'],
  ['DEMO-EYE01', 'Eyeshadow Palette - Desert', 'Forever52', 89.99, '8900000000154'],
  ['DEMO-EYE02', 'Kohl Kajal - Jet Black', 'Forever52', 19.99, '8900000000161'],
  ['DEMO-BRW01', 'Brow Definer Pencil - Brown', 'Forever52', 25, '8900000000178'],
  ['DEMO-PRM01', 'Pore Minimising Primer', 'Forever52', 49.99, '8900000000185'],
  ['DEMO-SPR01', 'Makeup Fixing Spray', 'Forever52', 40, '8900000000192'],
  ['DEMO-SPG01', 'Blending Sponge', 'Forever52', 10, '8900000000222'],
  ['DEMO-SHP01', 'Dual Sharpener', 'Forever52', 5, '8900000000239'],
  ['DEMO-OLD01', 'Discontinued Lip Liner (inactive)', 'Forever52', 20, '8900000000246'],
];

/** SAMPLE DATA ONLY. PINs are given via "Set PIN" (hashed on first login, as in the real workbook). */
export function demoTables(now: number, tolerance: string): { [table: string]: RowObj[] } {
  const d = new Date(now + 4 * 3600 * 1000);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  const settings: [string, string][] = [
    ['Official Monthly Allowance', '150'], ['Internal Tolerance', tolerance], ['Currency', 'AED'],
    ['Below Allowance Submission', 'Allowed'], ['Above Allowance Verification', 'Enabled'],
    ['Allow Duplicate Monthly Requests', 'No'], ['Allow Multiple Units Per SKU', 'Yes'], ['Max Units Per SKU', '3'],
    ['Carry Forward Unused Allowance', 'No'], ['Verification Mode', 'Manual'],
  ];
  return {
    ProductMaster: PRODUCTS.map(([sku, name, brand, rrp, barcode]) => ({ 'SKU Code': sku, 'Product Name': name, Brand: brand, RRP: rrp, Active: sku === 'DEMO-OLD01' ? 'No' : 'Yes', Barcode: barcode })),
    BA_Master: [
      { 'BA ID': 'BA0001', 'Mobile Number': '0501234567', 'PIN Hash': '', 'Set PIN': '123456', 'BA Name': 'Aisha Demo', Store: 'Demo Mall Store 1', Active: 'Yes', Retailer: 'Demo Retailer A', 'Monthly Allowance': '', 'Failed Logins': 0, 'Locked Until': '', 'Last Login': '' },
      { 'BA ID': 'BA0002', 'Mobile Number': '0559876543', 'PIN Hash': '', 'Set PIN': '123456', 'BA Name': 'Maria Sample', Store: 'Demo Mall Store 2', Active: 'Yes', Retailer: 'Demo Retailer A', 'Monthly Allowance': '', 'Failed Logins': 0, 'Locked Until': '', 'Last Login': '' },
      { 'BA ID': '', 'Mobile Number': '0521112233', 'PIN Hash': '', 'Set PIN': '123456', 'BA Name': 'Fatima Test', Store: 'Demo City Store', Active: 'Yes', Retailer: 'Demo Retailer B', 'Monthly Allowance': '', 'Failed Logins': 0, 'Locked Until': '', 'Last Login': '' },
      { 'BA ID': 'BA0004', 'Mobile Number': '0564445566', 'PIN Hash': '', 'Set PIN': '123456', 'BA Name': 'Inactive Demo', Store: 'Demo City Store', Active: 'No', Retailer: 'Demo Retailer B', 'Monthly Allowance': '', 'Failed Logins': 0, 'Locked Until': '', 'Last Login': '' },
    ],
    FOC_Settings: settings.map(([Setting, Value]) => ({ Setting, Value, Description: '' })),
    Submission_Periods: [{ 'Period ID': `P-${y}${mm}`, Month: m, Year: y, 'Opening Date': `${y}-${mm}-01`, 'Closing Date': `${y}-${mm}-${String(last).padStart(2, '0')}`, 'Period Status': 'Open', 'Created By': 'demo', 'Created Date': '' }],
    FOC_Requests: [],
    tblRequests: [],
    Audit_Log: [],
  };
}
