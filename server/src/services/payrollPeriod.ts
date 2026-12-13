const months = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export function payrollPeriod(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;

  const input = value.trim();
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(input)) return input;

  const match = /^([a-z]+)\s+(\d{4})$/i.exec(input);
  if (!match) return undefined;

  const month = months.findIndex(name => name.toLowerCase() === match[1].toLowerCase());
  if (month < 0) return undefined;

  return `${match[2]}-${String(month + 1).padStart(2, '0')}`;
}
