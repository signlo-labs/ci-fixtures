// Parses an issue key such as DEMO-7 into its project and number; null when it is not one.
const KEY = /^([A-Z][A-Z0-9]{1,9})-([1-9][0-9]{0,6})$/;

export function parseKey(key) {
  if (typeof key !== 'string') return null;
  const m = KEY.exec(key);
  return m ? { project: m[1], number: Number(m[2]) } : null;
}
