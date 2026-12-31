import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  generateInternalSku,
  getDisplaySku,
  isFallbackUnbrandedBrand,
  isInternalPlaceholderSku,
  resolveEffectiveBrandId,
} from './product-fallbacks';

const { getBrandsMock, createBrandMock, updateBrandMock, restoreBrandMock } = vi.hoisted(() => ({
  getBrandsMock: vi.fn(),
  createBrandMock: vi.fn(),
  updateBrandMock: vi.fn(),
  restoreBrandMock: vi.fn(),
}));

vi.mock('@/features/brands/brands.service', () => ({
  brandsService: {
    getBrands: getBrandsMock,
    createBrand: createBrandMock,
    updateBrand: updateBrandMock,
    restoreBrand: restoreBrandMock,
  },
}));

describe('product-fallbacks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('generates and detects internal placeholder SKUs cleanly', () => {
    const sku = generateInternalSku();
    expect(sku).toMatch(/^INTERNAL-[A-Z0-9]+-[A-Z0-9]+$/);
    expect(isInternalPlaceholderSku(sku)).toBe(true);
    expect(isInternalPlaceholderSku('TMP-123')).toBe(true);
    expect(isInternalPlaceholderSku('BON-HDO-100')).toBe(false);

    expect(getDisplaySku(sku)).toBeNull();
    expect(getDisplaySku('  BON-HDO-100  ')).toBe('BON-HDO-100');
  });

  it('detects fallback Unbranded brand records by name or slug', () => {
    expect(isFallbackUnbrandedBrand({ name: 'Unbranded' })).toBe(true);
    expect(isFallbackUnbrandedBrand({ slug: 'unbranded', name: 'Anything' })).toBe(true);
    expect(isFallbackUnbrandedBrand({ name: 'Bonfiglioli', slug: 'bonfiglioli' })).toBe(false);
    expect(isFallbackUnbrandedBrand(null)).toBe(false);
  });

  it('returns the explicitly selected brandId without calling brandsService', async () => {
    const result = await resolveEffectiveBrandId('brand-explicit');
    expect(result).toBe('brand-explicit');
    expect(getBrandsMock).not.toHaveBeenCalled();
  });

  it('reuses existing active Unbranded brand when brandId is empty', async () => {
    getBrandsMock.mockResolvedValueOnce({
      data: [{ id: 'unbranded-id', name: 'Unbranded', slug: 'unbranded', isActive: true }],
    });

    const result = await resolveEffectiveBrandId('');
    expect(result).toBe('unbranded-id');
    expect(updateBrandMock).not.toHaveBeenCalled();
    expect(createBrandMock).not.toHaveBeenCalled();
  });

  it('reactivates existing inactive Unbranded brand before returning it', async () => {
    getBrandsMock.mockResolvedValueOnce({
      data: [{ id: 'unbranded-id', name: 'Unbranded', slug: 'unbranded', isActive: false }],
    });
    updateBrandMock.mockResolvedValueOnce({
      id: 'unbranded-id',
      name: 'Unbranded',
      slug: 'unbranded',
      isActive: true,
    });

    const result = await resolveEffectiveBrandId('');
    expect(result).toBe('unbranded-id');
    expect(updateBrandMock).toHaveBeenCalledWith('unbranded-id', { isActive: true });
  });

  it('creates an active Unbranded fallback brand when none exists', async () => {
    getBrandsMock.mockResolvedValue({ data: [] });
    createBrandMock.mockResolvedValueOnce({
      id: 'new-unbranded-id',
      name: 'Unbranded',
      slug: 'unbranded',
      isActive: true,
    });

    const result = await resolveEffectiveBrandId('');
    expect(result).toBe('new-unbranded-id');
    expect(createBrandMock).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Unbranded',
        isActive: true,
      })
    );
  });
});
