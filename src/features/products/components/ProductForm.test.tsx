import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProductForm } from './ProductForm';

vi.mock('@/features/brands/hooks/useBrands', () => ({
  useBrands: () => ({
    data: {
      data: [
        { id: 'brand-1', name: 'Bonfiglioli', slug: 'bonfiglioli' },
        { id: 'brand-unbranded', name: 'Unbranded', slug: 'unbranded' },
      ],
    },
    isLoading: false,
  }),
}));

vi.mock('@/features/categories/hooks/useCategories', () => ({
  useCategories: () => ({
    data: { data: [{ id: 'category-1', name: 'Gearboxes' }] },
    isLoading: false,
  }),
}));

afterEach(cleanup);

describe('ProductForm', () => {
  it('shows clear inline errors when required fields are missing while Brand and SKU remain optional', () => {
    const onSubmit = vi.fn();
    render(<ProductForm mode="create" onSubmit={onSubmit} isPending={false} />);

    fireEvent.click(screen.getByRole('button', { name: 'Create Product' }));

    expect(screen.getByText('Enter a product name.')).toBeTruthy();
    expect(screen.queryByText('Select a brand.')).toBeNull();
    expect(screen.getByText('Select a category.')).toBeTruthy();
    expect(screen.queryByText('Enter a unique SKU.')).toBeNull();
    expect(screen.queryByRole('option', { name: 'Unbranded' })).toBeNull();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('rejects invalid pricing and non-http canonical URLs', () => {
    const onSubmit = vi.fn();
    render(<ProductForm mode="create" onSubmit={onSubmit} isPending={false} />);

    fireEvent.change(screen.getByLabelText(/Product Name/), {
      target: { value: 'Industrial Gearbox' },
    });
    fireEvent.change(screen.getByLabelText(/Brand/), { target: { value: 'brand-1' } });
    fireEvent.change(screen.getByLabelText(/Category/), { target: { value: 'category-1' } });
    fireEvent.change(screen.getByLabelText(/Price/), { target: { value: '-1' } });
    fireEvent.change(screen.getByLabelText(/Canonical URL/), {
      target: { value: 'ftp://example.com/product' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Product' }));

    expect(screen.getByText('Enter a valid price of 0 or more.')).toBeTruthy();
    expect(screen.getByText('Canonical URL must start with http:// or https://.')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits normalized product data without Brand and generates an internal SKU when SKU (Optional) is left blank', () => {
    const onSubmit = vi.fn();
    render(<ProductForm mode="create" onSubmit={onSubmit} isPending={false} />);

    expect(screen.queryByText('Internal Reference & Inventory')).toBeNull();
    expect(screen.getByLabelText(/SKU \(Optional\)/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Product Name/), {
      target: { value: '  Industrial Gearbox  ' },
    });
    fireEvent.change(screen.getByLabelText(/Category/), { target: { value: 'category-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Product' }));

    expect(onSubmit).toHaveBeenCalledOnce();
    const payload = onSubmit.mock.calls[0][0];
    expect(payload.sku).toMatch(/^INTERNAL-[A-Z0-9]+-[A-Z0-9]+$/);
    expect(payload.name).toBe('Industrial Gearbox');
    expect(payload.brandId).toBe('');
    expect(payload.categoryId).toBe('category-1');
  });

  it('accepts an explicit SKU when entered in SKU (Optional)', () => {
    const onSubmit = vi.fn();
    render(<ProductForm mode="create" onSubmit={onSubmit} isPending={false} />);

    fireEvent.change(screen.getByLabelText(/Product Name/), {
      target: { value: 'Helical Gearbox' },
    });
    fireEvent.change(screen.getByLabelText(/SKU \(Optional\)/), {
      target: { value: '  BON-HDO-100  ' },
    });
    fireEvent.change(screen.getByLabelText(/Category/), { target: { value: 'category-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Product' }));

    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onSubmit.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        name: 'Helical Gearbox',
        sku: 'BON-HDO-100',
        brandId: '',
        categoryId: 'category-1',
      })
    );
  });

  it('hides internal placeholder SKU in edit input while clearing Unbranded fallback selection', () => {
    const onSubmit = vi.fn();
    render(
      <ProductForm
        mode="edit"
        initialData={{
          name: 'Industrial Gearbox',
          sku: 'INTERNAL-ABC-123',
          brandId: 'brand-unbranded',
          brand: { id: 'brand-unbranded', name: 'Unbranded' },
          categoryId: 'category-1',
        }}
        onSubmit={onSubmit}
        isPending={false}
      />
    );

    const brandSelect = screen.getByLabelText(/Brand/) as HTMLSelectElement;
    const skuInput = screen.getByLabelText(/SKU \(Optional\)/) as HTMLInputElement;
    expect(brandSelect.value).toBe('');
    expect(skuInput.value).toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onSubmit.mock.calls[0][0].sku).toBeUndefined();
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Industrial Gearbox',
        brandId: '',
        categoryId: 'category-1',
      })
    );
  });

  it('clears the fallback Unbranded selection on edit while preserving existing real SKU', () => {
    const onSubmit = vi.fn();
    render(
      <ProductForm
        mode="edit"
        initialData={{
          name: 'Industrial Gearbox',
          sku: 'GBX-100',
          brandId: 'brand-unbranded',
          brand: { id: 'brand-unbranded', name: 'Unbranded' },
          categoryId: 'category-1',
        }}
        onSubmit={onSubmit}
        isPending={false}
      />
    );

    const brandSelect = screen.getByLabelText(/Brand/) as HTMLSelectElement;
    const skuInput = screen.getByLabelText(/SKU \(Optional\)/) as HTMLInputElement;
    expect(brandSelect.value).toBe('');
    expect(skuInput.value).toBe('GBX-100');

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Industrial Gearbox',
        sku: 'GBX-100',
        brandId: '',
        categoryId: 'category-1',
      })
    );
  });
});
