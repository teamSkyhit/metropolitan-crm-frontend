import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ProductForm } from './ProductForm';
import { ProductSpecificationsEditor } from './ProductSpecificationsEditor';
import { ProductKeyBenefitsEditor } from './ProductKeyBenefitsEditor';
import { ProductOverviewEditor } from './ProductOverviewEditor';

const createTestQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

function renderWithClient(ui: React.ReactElement) {
  const queryClient = createTestQueryClient();
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

vi.mock('@/features/brands/hooks/useBrands', () => ({
  useBrands: () => ({
    data: {
      data: [
        {
          id: 'brand-bonfiglioli',
          name: 'Bonfiglioli',
          logoUrl: 'https://example.com/bonfiglioli.png',
        },
      ],
    },
    isLoading: false,
  }),
}));

vi.mock('@/features/categories/hooks/useCategories', () => ({
  useCategories: () => ({
    data: {
      data: [{ id: 'cat-gearboxes', name: 'Industrial Gearboxes' }],
    },
    isLoading: false,
  }),
}));

vi.mock('../hooks/useProduct', () => ({
  useUpdateProductSpecifications: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
}));

afterEach(cleanup);

describe('Product CMS Order & Content Structure Alignment', () => {
  it('renders Basic Information and Brand without Product Description or Internal Reference & Inventory', () => {
    const onSubmit = vi.fn();
    renderWithClient(<ProductForm mode="create" onSubmit={onSubmit} isPending={false} />);

    // Section 1: Basic Product Information
    expect(screen.getByText('1. Basic Product Information')).toBeDefined();
    expect(screen.getByLabelText(/Product Name/)).toBeDefined();
    expect(screen.getByLabelText(/SKU \(Optional\)/)).toBeDefined();
    expect(screen.getByLabelText(/Category/)).toBeDefined();

    // Product Description section is removed from CRM
    expect(screen.queryByText('2. Product Description')).toBeNull();
    expect(
      screen.queryByPlaceholderText(/Detailed description with markdown formatting/i)
    ).toBeNull();

    // Section 2: Brand (optional)
    expect(screen.getByText('2. Brand')).toBeDefined();
    expect(screen.getByLabelText(/Brand \(Optional\)/)).toBeDefined();

    // Internal Reference & Inventory banner remains removed from CRM
    expect(screen.queryByText('Internal Reference & Inventory')).toBeNull();

    // Product Overview was moved out of core ProductForm into Supplementary sections
    expect(screen.queryByText('Product Overview (Optional)')).toBeNull();
  });

  it('preserves existing description in submission payload when editing without rendering the section', () => {
    const onSubmit = vi.fn();
    renderWithClient(
      <ProductForm
        mode="edit"
        initialData={{
          name: 'Helical Reducer',
          sku: 'HLR-200',
          brandId: 'brand-bonfiglioli',
          categoryId: 'cat-gearboxes',
          description: 'Heavy-duty industrial gearbox engineered for mining.',
        }}
        onSubmit={onSubmit}
        isPending={false}
      />
    );

    expect(screen.queryByText('2. Product Description')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Helical Reducer',
        sku: 'HLR-200',
        brandId: 'brand-bonfiglioli',
        categoryId: 'cat-gearboxes',
        description: 'Heavy-duty industrial gearbox engineered for mining.',
      })
    );
  });

  it('renders Technical Specifications with explicit Optional badge and no mid-page Save button in controlled mode', () => {
    renderWithClient(
      <ProductSpecificationsEditor
        value={[]}
        onChange={vi.fn()}
        externalError="Both Key and Value are required for all specifications."
      />
    );

    expect(screen.getByText('4. Technical Specifications')).toBeDefined();
    expect(screen.getByText('Optional')).toBeDefined();
    expect(screen.getByRole('button', { name: /Add Row/i })).toBeDefined();
    expect(screen.queryByRole('button', { name: /Save Specifications/i })).toBeNull();
    expect(
      screen.getByText('Both Key and Value are required for all specifications.')
    ).toBeDefined();
  });

  it('supports hiding the inline submit bar and assigning formId for bottom-of-page submission', () => {
    const onSubmit = vi.fn();
    const { container } = renderWithClient(
      <ProductForm
        formId="product-core-form"
        hideSubmitBar
        mode="edit"
        onSubmit={onSubmit}
        isPending={false}
      />
    );

    const formEl = container.querySelector('#product-core-form');
    expect(formEl).not.toBeNull();
    expect(screen.queryByRole('button', { name: /Save Changes/i })).toBeNull();
  });

  it('dynamically displays Visible on Website when Key Benefits exist and Hidden on Website when empty', () => {
    // Empty state
    const { unmount } = renderWithClient(
      <ProductKeyBenefitsEditor benefits={[]} onChange={vi.fn()} />
    );
    expect(screen.getByText('Key Benefits (Optional)')).toBeDefined();
    expect(screen.getAllByText(/Hidden on Website/i).length).toBeGreaterThan(0);
    unmount();

    // With benefits added
    renderWithClient(
      <ProductKeyBenefitsEditor
        benefits={[
          { id: 'b1', icon: 'shield', title: 'Quality', description: 'Certified', sortOrder: 0 },
        ]}
        onChange={vi.fn()}
      />
    );
    expect(screen.getAllByText(/Visible on Website/i).length).toBeGreaterThan(0);
  });

  it('dynamically displays Visible on Website when Product Overview has data, and Hidden on Website when empty', () => {
    // Empty state
    const { unmount } = renderWithClient(<ProductOverviewEditor value={null} onChange={vi.fn()} />);
    expect(screen.getByText('Product Overview (Optional)')).toBeDefined();
    expect(screen.getAllByText(/Hidden on Website/i).length).toBeGreaterThan(0);
    unmount();

    // Populated state with overview text and diagram metadata
    renderWithClient(
      <ProductOverviewEditor
        value={
          'Comprehensive technical overview text.\n\n<!-- [overview-image: https://cdn.example.com/diagram.png] -->'
        }
        onChange={vi.fn()}
      />
    );

    expect(screen.getAllByText(/Visible on Website/i).length).toBeGreaterThan(0);
    expect(screen.getByAltText('Product Overview Diagram')).toBeDefined();
  });
});
