export const aed = (fils: number, currency = 'AED') =>
  `${currency} ${(fils / 100).toLocaleString('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const aedShort = (fils: number) =>
  (fils / 100).toLocaleString('en-AE', { minimumFractionDigits: fils % 100 ? 2 : 0, maximumFractionDigits: 2 });

export const dateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' }) : '—';

export const dateOnly = (isoDate: string | null | undefined) => {
  if (!isoDate) return '—';
  const d = isoDate.length === 10 ? new Date(`${isoDate}T12:00:00+04:00`) : new Date(isoDate);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dubai' });
};

export const monthName = (m: number) =>
  ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1] ?? '';

export function greeting(): string {
  const h = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Dubai' }));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
