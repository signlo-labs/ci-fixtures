// The public link of a ticket, shared outside the tracker: a path made of the ticket's title slug and
// its issue key.
import { slugify } from './slug.js';
import { parseKey } from './key.js';

export function publicPath(key, title) {
  const k = parseKey(key);
  if (!k) throw new TypeError('not an issue key');
  return '/t/' + slugify(title) + '-' + k.project.toLowerCase() + '-' + k.number;
}
