// UAE mobile numbers are stored as text in the form 9715XXXXXXXX.

const UAE_MOBILE = /^9715[024568]\d{7}$/;

export function normalizeMobile(input: unknown): string | null {
  if (input === null || input === undefined) return null;
  let d = String(input).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('9710')) d = '971' + d.slice(4);
  if (d.length === 10 && d.startsWith('05')) d = '971' + d.slice(1);
  if (d.length === 9 && d.startsWith('5')) d = '971' + d;
  return UAE_MOBILE.test(d) ? d : null;
}

export function maskMobile(mobile: string): string {
  if (mobile.length < 4) return '****';
  return `+${mobile.slice(0, 3)} •• ••• ${mobile.slice(-4)}`;
}
