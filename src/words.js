// Counts the words of a ticket title: runs of ASCII letters or digits.
export function wordCount(title) {
  if (typeof title !== 'string') return 0;
  const m = title.match(/[A-Za-z0-9]+/g);
  return m ? m.length : 0;
}
