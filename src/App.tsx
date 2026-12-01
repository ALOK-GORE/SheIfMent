import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext.tsx';
import { ThemeProvider } from './contexts/ThemeContext.tsx';
import { ActiveTab, Header } from './components/Header.tsx';
import { InventoryView } from './components/InventoryView.tsx';
import { CategoriesTagsView } from './components/CategoriesTagsView.tsx';
import { OverviewApiView } from './components/OverviewApiView.tsx';
import { ProductModal } from './components/ProductModal.tsx';
import { ProductTagsModal } from './components/ProductTagsModal.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { api } from './lib/api.ts';
import type {
  CategoryResponse,
  ProductPayload,
  ProductResponse,
  TagResponse,
} from './types/inventory.ts';

function SheIfMentShell() {
  const { user, openAuthModal, getToken } = useAuth();
  const [activeTab, setActiveTab] = useState<ActiveTab>('inventory');

  // Data state (always starts empty until a user signs in)
  const [products, setProducts] = useState<ProductResponse[]>([]);
  const [totalProducts, setTotalProducts] = useState(0);
  const [hasMoreProducts, setHasMoreProducts] = useState(false);
  const [totalIsExact, setTotalIsExact] = useState(true);
  const [categories, setCategories] = useState<CategoryResponse[]>([]);
  const [tags, setTags] = useState<TagResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filter & pagination state
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [skip, setSkip] = useState(0);
  const [limit, setLimit] = useState(10);

  // Modals state
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [productModalMode, setProductModalMode] = useState<'create' | 'edit'>('create');
  const [editingProduct, setEditingProduct] = useState<ProductResponse | null>(null);
  const [taggingProductId, setTaggingProductId] = useState<number | null>(null);

  const latestProductsReqRef = useRef(0);
  const userKey = user ? `${user.id}:${user.email}` : null;

  // Clear all inventory state immediately on sign-out or account change
  useEffect(() => {
    latestProductsReqRef.current += 1;
    setProducts([]);
    setTotalProducts(0);
    setHasMoreProducts(false);
    setTotalIsExact(true);
    setCategories([]);
    setTags([]);
    setLoading(false);
    setLoadError(null);
    setSearch('');
    setDebouncedSearch('');
    setSelectedCategoryId('');
    setMaxPrice('');
    setSkip(0);
    setProductModalOpen(false);
    setEditingProduct(null);
    setTaggingProductId(null);
  }, [userKey]);

  // Debounce search input cleanly and reset to page 1 only when search changes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch((prev) => {
        if (prev !== search) {
          setSkip(0);
        }
        return search;
      });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [search]);

  const fetchTaxonomy = useCallback(async () => {
    if (!userKey) return;
    const token = await getToken();
    if (!token) return;
    try {
      const [cats, allTags] = await Promise.all([api.getCategories(token), api.getTags(token)]);
      setCategories(cats);
      setTags(allTags);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load categories and tags.');
    }
  }, [userKey, getToken]);

  const fetchProducts = useCallback(async () => {
    if (!userKey) {
      setLoading(false);
      return;
    }
    const token = await getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    const requestId = ++latestProductsReqRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const parsedCategory = selectedCategoryId ? Number(selectedCategoryId) : undefined;
      const parsedMaxPrice =
        maxPrice.trim() !== '' && Number(maxPrice) > 0 ? Number(maxPrice) : undefined;

      const data = await api.getProducts(
        {
          skip,
          limit,
          category_id: parsedCategory,
          max_price: parsedMaxPrice,
          search: debouncedSearch.trim() || undefined,
        },
        token
      );
      if (requestId !== latestProductsReqRef.current) {
        return;
      }
      setProducts(data.items);
      setTotalProducts(data.total);
      setHasMoreProducts(Boolean(data.hasMore));
      setTotalIsExact(data.totalIsExact !== false);
    } catch (err) {
      if (requestId !== latestProductsReqRef.current) {
        return;
      }
      setLoadError(err instanceof Error ? err.message : 'Failed to load inventory.');
    } finally {
      if (requestId === latestProductsReqRef.current) {
        setLoading(false);
      }
    }
  }, [userKey, getToken, skip, limit, selectedCategoryId, maxPrice, debouncedSearch]);

  useEffect(() => {
    if (!userKey) return;
    fetchTaxonomy();
  }, [userKey, fetchTaxonomy]);

  useEffect(() => {
    if (!userKey) return;
    fetchProducts();
  }, [userKey, fetchProducts]);

  const refreshAll = useCallback(async () => {
    await Promise.all([fetchProducts(), fetchTaxonomy()]);
  }, [fetchProducts, fetchTaxonomy]);

  const handleSaveProduct = async (payload: ProductPayload, productId?: number) => {
    const token = await getToken();
    if (productModalMode === 'edit' && productId !== undefined) {
      await api.updateProduct(productId, payload, token);
    } else {
      await api.createProduct(payload, token);
    }
    await refreshAll();
  };

  const handleDeleteProduct = async (product: ProductResponse) => {
    const token = await getToken();
    await api.deleteProduct(product.id, token);
    if (products.length === 1 && skip > 0) {
      setSkip(Math.max(0, skip - limit));
    } else {
      await refreshAll();
    }
  };

  const handleAttachTag = async (productId: number, tagId: number) => {
    const token = await getToken();
    await api.attachTag(productId, tagId, token);
    await refreshAll();
  };

  const handleDetachTag = async (productId: number, tagId: number) => {
    const token = await getToken();
    await api.detachTag(productId, tagId, token);
    await refreshAll();
  };

  const handleCreateCategory = async (name: string) => {
    const token = await getToken();
    await api.createCategory(name, token);
    await fetchTaxonomy();
  };

  const handleUpdateCategory = async (id: number, name: string) => {
    const token = await getToken();
    await api.updateCategory(id, name, token);
    await refreshAll();
  };

  const handleDeleteCategory = async (id: number) => {
    const token = await getToken();
    await api.deleteCategory(id, token);
    if (selectedCategoryId === String(id)) {
      setSelectedCategoryId('');
    }
    await refreshAll();
  };

  const handleCreateTag = async (name: string) => {
    const token = await getToken();
    await api.createTag(name, token);
    await fetchTaxonomy();
  };

  const handleDeleteTag = async (id: number) => {
    const token = await getToken();
    await api.deleteTag(id, token);
    await refreshAll();
  };

  const taggingProduct =
    taggingProductId !== null ? products.find((p) => p.id === taggingProductId) ?? null : null;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
      <Header activeTab={activeTab} onSelectTab={setActiveTab} />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-8">
        {activeTab === 'inventory' ? (
          <InventoryView
            products={products}
            total={totalProducts}
            hasMore={hasMoreProducts}
            totalIsExact={totalIsExact}
            skip={skip}
            limit={limit}
            categories={categories}
            selectedCategoryId={selectedCategoryId}
            maxPrice={maxPrice}
            search={search}
            loading={loading}
            error={loadError}
            isAuthenticated={Boolean(user)}
            onSearchChange={setSearch}
            onCategoryChange={(val) => {
              setSelectedCategoryId(val);
              setSkip(0);
            }}
            onMaxPriceChange={(val) => {
              setMaxPrice(val);
              setSkip(0);
            }}
            onLimitChange={(nextLimit) => {
              setLimit(nextLimit);
              setSkip(0);
            }}
            onPageChange={setSkip}
            onResetFilters={() => {
              setSearch('');
              setDebouncedSearch('');
              setSelectedCategoryId('');
              setMaxPrice('');
              setSkip(0);
            }}
            onOpenCreate={() => {
              if (!user) {
                openAuthModal();
                return;
              }
              setProductModalMode('create');
              setEditingProduct(null);
              setProductModalOpen(true);
            }}
            onOpenEdit={(product) => {
              if (!user) {
                openAuthModal();
                return;
              }
              setProductModalMode('edit');
              setEditingProduct(product);
              setProductModalOpen(true);
            }}
            onOpenTags={(product) => {
              if (!user) {
                openAuthModal();
                return;
              }
              setTaggingProductId(product.id);
            }}
            onDeleteProduct={handleDeleteProduct}
            onSignIn={openAuthModal}
            onGoToTaxonomy={() => setActiveTab('taxonomy')}
            onRetry={() => void refreshAll()}
          />
        ) : activeTab === 'taxonomy' ? (
          <CategoriesTagsView
            categories={categories}
            tags={tags}
            isAuthenticated={Boolean(user)}
            onSignIn={openAuthModal}
            onCreateCategory={handleCreateCategory}
            onUpdateCategory={handleUpdateCategory}
            onDeleteCategory={handleDeleteCategory}
            onCreateTag={handleCreateTag}
            onDeleteTag={handleDeleteTag}
          />
        ) : (
          <OverviewApiView />
        )}
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800/80 py-5">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>SheIfMent · Inventory Management API Showcase</span>
          <span>PostgreSQL · Per-User Inventory · REST API</span>
        </div>
      </footer>

      <ProductModal
        isOpen={productModalOpen}
        mode={productModalMode}
        initialProduct={editingProduct}
        categories={categories}
        isAuthenticated={Boolean(user)}
        onSignIn={openAuthModal}
        onClose={() => setProductModalOpen(false)}
        onGoToTaxonomy={() => setActiveTab('taxonomy')}
        onSubmit={handleSaveProduct}
      />

      <ProductTagsModal
        product={taggingProduct}
        allTags={tags}
        isAuthenticated={Boolean(user)}
        onSignIn={openAuthModal}
        onClose={() => setTaggingProductId(null)}
        onAttachTag={handleAttachTag}
        onDetachTag={handleDetachTag}
      />

      <AuthModal />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <SheIfMentShell />
      </AuthProvider>
    </ThemeProvider>
  );
}
