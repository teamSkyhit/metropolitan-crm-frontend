/**
 * Generates a clean, unique fallback SKU adhering to backend validation rules:
 * - Must start with an alphanumeric character
 * - Only contains letters, numbers, hyphens, underscores, dots, and slashes
 * - Cannot be empty
 * - Length is well within the 100 character maximum limit
 */
export function generateFallbackSku(productName?: string): string {
  const cleanName = (productName || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '')
    .slice(0, 20);

  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();

  if (cleanName && /^[A-Z0-9]/.test(cleanName)) {
    return `${cleanName}-${random}`;
  }

  return `SKU-${timestamp}-${random}`;
}
