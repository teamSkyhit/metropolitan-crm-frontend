import { describe, it, expect } from 'vitest';
import { generateFallbackSku } from './sku';

describe('generateFallbackSku', () => {
  const SKU_REGEX = /^[a-zA-Z0-9][-a-zA-Z0-9._/]*$/;

  it('generates a valid SKU from product name', () => {
    const sku = generateFallbackSku('HDO Bevel Helical Reducer');
    expect(sku).toBeDefined();
    expect(sku.length).toBeGreaterThan(0);
    expect(sku.length).toBeLessThanOrEqual(100);
    expect(SKU_REGEX.test(sku)).toBe(true);
    expect(sku.startsWith('HDO-BEVEL-HELICAL-R')).toBe(true);
  });

  it('handles names with special characters cleanly', () => {
    const sku = generateFallbackSku('*** Gearbox #500 (Heavy Duty) ***');
    expect(sku).toBeDefined();
    expect(SKU_REGEX.test(sku)).toBe(true);
    expect(sku.startsWith('GEARBOX-500-HEAVY-D')).toBe(true);
  });

  it('generates a fallback SKU when product name is empty or undefined', () => {
    const sku1 = generateFallbackSku('');
    expect(sku1.startsWith('SKU-')).toBe(true);
    expect(SKU_REGEX.test(sku1)).toBe(true);

    const sku2 = generateFallbackSku(undefined);
    expect(sku2.startsWith('SKU-')).toBe(true);
    expect(SKU_REGEX.test(sku2)).toBe(true);
  });
});
