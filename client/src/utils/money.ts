// Shift decimal digits as text to avoid division/rounding artifacts.
export function formatMoney(value: number, compact = false) {
  const n = Number(value);
  if (!Number.isFinite(n)) return { whole: '0', fraction: '', suffix: '', unit: '元', text: '0' };
  const absolute = Math.abs(n);
  const places = absolute >= 10000 ? 4 : 0;
  const suffix = places === 4 ? '万' : '';
  if (compact && places) {
    const rounded = Math.round(absolute / Math.pow(10, places - 2)) / 100;
    const [digits, fraction = ''] = rounded.toFixed(2).replace(/\.?0+$/, '').split('.');
    const whole = (n > 0 ? '+' : n < 0 ? '-' : '') + digits;
    return { whole, fraction, suffix, unit: '元', text: whole + (fraction ? '.' + fraction : '') + suffix };
  }
  let raw = String(absolute);
  if (/e/i.test(raw)) {
    const [mantissa, exponent] = raw.toLowerCase().split('e');
    const [a, b = ''] = mantissa.split('.');
    const digits = a + b, position = a.length + Number(exponent);
    raw = position <= 0 ? '0.' + '0'.repeat(-position) + digits : position >= digits.length ? digits + '0'.repeat(position - digits.length) : digits.slice(0, position) + '.' + digits.slice(position);
  }
  const [integer, decimal = ''] = raw.split('.');
  const padded = integer.padStart(places + 1, '0');
  const wholeDigits = places ? padded.slice(0, -places) : integer;
  const fraction = ((places ? padded.slice(-places) : '') + decimal).replace(/0+$/, '');
  const whole = (n > 0 ? '+' : n < 0 ? '-' : '') + wholeDigits;
  return { whole, fraction, suffix, unit: '元', text: whole + (fraction ? '.' + fraction : '') + suffix };
}
