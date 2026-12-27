const UUID_PDF_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.pdf$/i;

export function isValidPrivateObjectPath(path, prefix) {
  if (typeof path !== 'string' || typeof prefix !== 'string' || !prefix) return false;
  const prefixParts = prefix.split('/');
  if (prefixParts.length !== 3 || prefixParts.some(part => !part || part === '.' || part === '..')) return false;
  if (!['assignments', 'submissions'].includes(prefixParts[0])) return false;
  const expectedStart = `${prefix}/`;
  if (!path.startsWith(expectedStart)) return false;
  const fileName = path.slice(expectedStart.length);
  return !fileName.includes('/') && UUID_PDF_NAME.test(fileName);
}
