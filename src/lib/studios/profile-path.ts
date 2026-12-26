// Decode a profile path once, rejecting encoded separators.
export function profileUsername(segment: string) {
  try {
    const value = decodeURIComponent(segment).trim();
    return /[/\\\u0000]/.test(value) ? '' : value;
  } catch {
    return '';
  }
}
