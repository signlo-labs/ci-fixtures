// Turns a ticket title into a URL slug: lowercase ASCII letters and digits joined by single
// hyphens, at most 48 characters, never starting or ending with a hyphen.
const MAX_LENGTH = 48; // the longest slug kept

export function slugify(title) {
  if (typeof title !== 'string') throw new TypeError('title must be a string');
  const plain = title.normalize('NFKD').replace(/[̀-ͯ]/g, '');
  const joined = plain.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return joined.slice(0, MAX_LENGTH).replace(/-+$/, '');
}
