// SAMPLE DATA ONLY – used when DATA_SOURCE=memory (local development). Contains no real employees.
import { hashSecret } from '../lib/crypto';
import { dubaiDate } from '../lib/time';
import { DEFAULT_SETTING_ROWS, T, type RawTables, type Row } from './tables';

export const SAMPLE_PIN = '123456';
export const SAMPLE_ADMIN = { loginId: 'admin', password: 'Admin@12345' };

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
  ['DEMO-NL02', 'Gel Nail Colour - Red', 'Character', 15, '8900000000109'],
  ['DEMO-A001', 'Two Way Cake - Natural', 'Forever52', 55, '8900000000116'],
  ['DEMO-A002', 'Two Way Cake - Sand', 'Forever52', 55, '8900000000123'],
  ['DEMO-FND01', 'HD Liquid Foundation - 102', 'Forever52', 65, '8900000000130'],
  ['DEMO-FND02', 'HD Liquid Foundation - 104', 'Forever52', 65, '8900000000147'],
  ['DEMO-EYE01', 'Eyeshadow Palette - Desert', 'Forever52', 89.99, '8900000000154'],
  ['DEMO-EYE02', 'Kohl Kajal - Jet Black', 'Forever52', 19.99, '8900000000161'],
  ['DEMO-BRW01', 'Brow Definer Pencil - Brown', 'Forever52', 25, '8900000000178'],
  ['DEMO-PRM01', 'Pore Minimising Primer', 'Forever52', 49.99, '8900000000185'],
  ['DEMO-SPR01', 'Makeup Fixing Spray', 'Forever52', 40, '8900000000192'],
  ['DEMO-BLS01', 'Blush Duo - Peach', 'Forever52', 38, '8900000000208'],
  ['DEMO-HL01', 'Liquid Highlighter - Pearl', 'Forever52', 42.5, '8900000000215'],
  ['DEMO-SPG01', 'Blending Sponge', 'Forever52', 10, '8900000000222'],
  ['DEMO-SHP01', 'Dual Sharpener', 'Forever52', 5, '8900000000239'],
  ['DEMO-OLD01', 'Discontinued Lip Liner (inactive)', 'Forever52', 20, '8900000000246'],
];

const BAS: [string, string, string, string, string, string][] = [
  ['BA0001', '0501234567', 'Aisha Demo', 'Demo Retailer A', 'Demo Mall Store 1', 'Yes'],
  ['BA0002', '0559876543', 'Maria Sample', 'Demo Retailer A', 'Demo Mall Store 2', 'Yes'],
  ['BA0003', '0521112233', 'Fatima Test', 'Demo Retailer B', 'Demo City Store', 'Yes'],
  ['BA0004', '0564445566', 'Inactive Demo', 'Demo Retailer B', 'Demo City Store', 'No'],
];

export async function buildSeed(pepper: string, now = Date.now()): Promise<RawTables> {
  const pinHash = await hashSecret(SAMPLE_PIN, pepper);
  const adminHash = await hashSecret(SAMPLE_ADMIN.password, pepper);
  const today = dubaiDate(now);
  const [y, m] = today.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const settings: Row[] = DEFAULT_SETTING_ROWS.map(([s, v, d]) => ({
    Setting: s,
    // Development placeholder only. The real tolerance lives in the FOC_Settings table of the live workbook.
    Value: s === 'Internal Tolerance' ? '4' : v,
    Description: d,
  }));

  return {
    [T.products]: PRODUCTS.map(([sku, name, brand, rrp, barcode]) => ({
      'SKU Code': sku, 'Product Name': name, Brand: brand, RRP: rrp, Active: sku === 'DEMO-OLD01' ? 'No' : 'Yes', Barcode: barcode,
    })),
    [T.bas]: BAS.map(([id, mobile, name, retailer, store, active]) => ({
      'BA ID': id, 'Mobile Number': mobile, 'PIN Hash': pinHash, 'BA Name': name, Store: store, Active: active,
      Retailer: retailer, 'Monthly Allowance': '', 'Failed Logins': 0, 'Locked Until': '', 'Last Login': '', 'Created Date': today,
    })),
    [T.admins]: [{ 'Login ID': SAMPLE_ADMIN.loginId, 'Password Hash': adminHash, Name: 'Demo MIS Admin', Role: 'MIS Admin', Active: 'Yes' }],
    [T.settings]: settings,
    [T.periods]: [{
      'Period ID': `P-${y}${String(m).padStart(2, '0')}`, Month: m, Year: y,
      'Opening Date': `${y}-${String(m).padStart(2, '0')}-01`,
      'Closing Date': `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
      'Period Status': 'Open', 'Created By': 'seed', 'Created Date': today,
    }],
    [T.headers]: [],
    [T.lines]: [],
    [T.audit]: [],
  };
}
