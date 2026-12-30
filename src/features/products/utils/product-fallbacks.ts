import { brandsService } from '@/features/brands/brands.service';
import type { Brand } from '@/features/brands/types';

export const INTERNAL_SKU_PREFIX = 'INTERNAL-';
export const UNBRANDED_FALLBACK_BRAND_NAME = 'Unbranded';
export const UNBRANDED_FALLBACK_BRAND_SLUG = 'unbranded';

const FALLBACK_BRAND_DESCRIPTION =
  'Internal placeholder for products saved without a brand. Hidden on the public website.';

export function generateInternalSku(): string {
  const timestampPart = Date.now().toString(36).toUpperCase();
  const randomPart = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${INTERNAL_SKU_PREFIX}${timestampPart}-${randomPart}`;
}

export function isInternalPlaceholderSku(sku?: string | null): boolean {
  if (!sku) return false;
  const upper = sku.trim().toUpperCase();
  return upper.startsWith(INTERNAL_SKU_PREFIX) || upper.startsWith('TMP-');
}

export function getDisplaySku(sku?: string | null): string | null {
  if (!sku) return null;
  const trimmed = sku.trim();
  if (!trimmed || isInternalPlaceholderSku(trimmed)) {
    return null;
  }
  return trimmed;
}

export function isFallbackUnbrandedBrand(
  brand?: { name?: string | null; slug?: string | null } | null
): boolean {
  if (!brand) return false;
  const normalizedSlug = brand.slug?.trim().toLowerCase();
  const normalizedName = brand.name?.trim().toLowerCase();
  return (
    normalizedSlug === UNBRANDED_FALLBACK_BRAND_SLUG ||
    normalizedName === UNBRANDED_FALLBACK_BRAND_NAME.toLowerCase()
  );
}

async function findFallbackBrand(): Promise<Brand | undefined> {
  const searched = await brandsService.getBrands({
    search: UNBRANDED_FALLBACK_BRAND_NAME,
    limit: 50,
  });
  const match = searched.data.find((brand) => isFallbackUnbrandedBrand(brand));
  if (match) return match;

  const firstPage = await brandsService.getBrands({ limit: 100 });
  return firstPage.data.find((brand) => isFallbackUnbrandedBrand(brand));
}

function extractConflictBrandId(err: unknown): string | undefined {
  const responseData = (
    err as {
      response?: {
        data?: {
          error?: {
            details?: unknown;
          };
        };
      };
    }
  )?.response?.data;

  const details = responseData?.error?.details;
  if (!details) return undefined;

  if (Array.isArray(details)) {
    for (const item of details) {
      if (item && typeof item === 'object') {
        const record = item as Record<string, unknown>;
        if (typeof record.id === 'string') return record.id;
        if (typeof record.brandId === 'string') return record.brandId;
        if (typeof record.existingId === 'string') return record.existingId;
      }
    }
  } else if (typeof details === 'object') {
    const record = details as Record<string, unknown>;
    if (typeof record.id === 'string') return record.id;
    if (typeof record.brandId === 'string') return record.brandId;
    if (typeof record.existingId === 'string') return record.existingId;
  }

  return undefined;
}

/**
 * Resolves a valid, active brand UUID for backend product validation when Brand is left unselected.
 * Uses an internal "Unbranded" brand record (creating or activating it as needed) so backend
 * schemas do not need to change while keeping Brand optional in the CRM UI.
 */
export async function resolveEffectiveBrandId(brandId?: string | null): Promise<string> {
  const trimmedBrandId = brandId?.trim();
  if (trimmedBrandId) {
    return trimmedBrandId;
  }

  const existing = await findFallbackBrand();
  if (existing) {
    if (!existing.isActive) {
      await brandsService.updateBrand(existing.id, { isActive: true });
    }
    return existing.id;
  }

  try {
    const created = await brandsService.createBrand({
      name: UNBRANDED_FALLBACK_BRAND_NAME,
      description: FALLBACK_BRAND_DESCRIPTION,
      isActive: true,
    });
    return created.id;
  } catch (err: unknown) {
    const retried = await findFallbackBrand();
    if (retried) {
      if (!retried.isActive) {
        await brandsService.updateBrand(retried.id, { isActive: true });
      }
      return retried.id;
    }

    const conflictId = extractConflictBrandId(err);
    if (conflictId) {
      const restored = await brandsService.restoreBrand(conflictId);
      if (!restored.isActive) {
        await brandsService.updateBrand(restored.id, { isActive: true });
      }
      return restored.id;
    }

    throw err;
  }
}
