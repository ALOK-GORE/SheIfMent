import type {
  CategoryResponse,
  PaginatedProductsResponse,
  ProductPayload,
  ProductResponse,
  TagResponse,
} from '../types/inventory.ts';
import { extractApiErrorDetail, normalizeProductsPage } from './validation.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }
}

const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
export const IS_FASTAPI_MODE = Boolean(RAW_API_BASE);
export const API_BASE = RAW_API_BASE ? RAW_API_BASE.replace(/\/$/, '') : '/api';

export interface FastApiUser {
  id: number;
  username: string;
  email: string;
}

export interface FastApiTokenResponse {
  access_token: string;
  token_type: string;
}

function isRetryableNetworkError(error: unknown): boolean {
  return error instanceof TypeError;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => globalThis.setTimeout(resolve, ms));
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const url = `${API_BASE}${path}`;
  const method = (options.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers as Record<string, string> | undefined),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const maxAttempts = method === 'GET' ? 3 : 1;
  let res: Response | null = null;
  let lastNetworkError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      res = await fetch(url, {
        cache: 'no-store',
        ...options,
        headers,
      });
      lastNetworkError = null;
      break;
    } catch (err) {
      lastNetworkError = err;
      if (attempt < maxAttempts && isRetryableNetworkError(err)) {
        await sleep(attempt * 400);
        continue;
      }
      throw new ApiError(
        0,
        'Could not reach the server. Please check your internet connection or tap Retry.'
      );
    }
  }

  if (!res) {
    throw lastNetworkError instanceof Error
      ? lastNetworkError
      : new ApiError(0, 'Could not reach the server.');
  }

  if (res.status === 204) {
    return undefined as T;
  }

  let data: unknown = null;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await res.json();
  }

  if (!res.ok) {
    throw new ApiError(res.status, extractApiErrorDetail(data, res.status));
  }

  return data as T;
}

export const api = {
  async getProducts(
    params: {
      skip?: number;
      limit?: number;
      category_id?: number;
      max_price?: number;
      search?: string;
    },
    token: string | null
  ): Promise<PaginatedProductsResponse> {
    const skip = params.skip ?? 0;
    const requestedLimit = params.limit ?? 20;
    const fetchLimit = IS_FASTAPI_MODE ? Math.min(requestedLimit + 1, 100) : requestedLimit;

    const searchParams = new URLSearchParams();
    searchParams.set('skip', String(skip));
    searchParams.set('limit', String(fetchLimit));
    if (params.category_id !== undefined) searchParams.set('category_id', String(params.category_id));
    if (params.max_price !== undefined) searchParams.set('max_price', String(params.max_price));
    if (params.search) searchParams.set('search', params.search);
    const qs = searchParams.toString();
    const res = await request<PaginatedProductsResponse | ProductResponse[]>(
      `/products${qs ? `?${qs}` : ''}`,
      {},
      token
    );
    return normalizeProductsPage(res, skip, requestedLimit);
  },

  createProduct(payload: ProductPayload, token: string | null): Promise<ProductResponse> {
    return request<ProductResponse>(
      '/products',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    );
  },

  updateProduct(
    productId: number,
    payload: ProductPayload,
    token: string | null
  ): Promise<ProductResponse> {
    return request<ProductResponse>(
      `/products/${productId}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      token
    );
  },

  deleteProduct(productId: number, token: string | null): Promise<void> {
    return request<void>(`/products/${productId}`, { method: 'DELETE' }, token);
  },

  attachTag(productId: number, tagId: number, token: string | null): Promise<ProductResponse> {
    return request<ProductResponse>(
      `/products/${productId}/tags/${tagId}`,
      { method: 'POST' },
      token
    );
  },

  detachTag(productId: number, tagId: number, token: string | null): Promise<ProductResponse> {
    return request<ProductResponse>(
      `/products/${productId}/tags/${tagId}`,
      { method: 'DELETE' },
      token
    );
  },

  getCategories(token: string | null): Promise<CategoryResponse[]> {
    return request<CategoryResponse[]>('/categories', {}, token);
  },

  createCategory(name: string, token: string | null): Promise<CategoryResponse> {
    return request<CategoryResponse>(
      '/categories',
      { method: 'POST', body: JSON.stringify({ name }) },
      token
    );
  },

  updateCategory(categoryId: number, name: string, token: string | null): Promise<CategoryResponse> {
    return request<CategoryResponse>(
      `/categories/${categoryId}`,
      { method: 'PUT', body: JSON.stringify({ name }) },
      token
    );
  },

  deleteCategory(categoryId: number, token: string | null): Promise<void> {
    return request<void>(`/categories/${categoryId}`, { method: 'DELETE' }, token);
  },

  getTags(token: string | null): Promise<TagResponse[]> {
    return request<TagResponse[]>('/tags', {}, token);
  },

  createTag(name: string, token: string | null): Promise<TagResponse> {
    return request<TagResponse>(
      '/tags',
      { method: 'POST', body: JSON.stringify({ name }) },
      token
    );
  },

  deleteTag(tagId: number, token: string | null): Promise<void> {
    return request<void>(`/tags/${tagId}`, { method: 'DELETE' }, token);
  },

  authRegister(payload: {
    username: string;
    email: string;
    password: string;
  }): Promise<FastApiUser & { message: string }> {
    return request<FastApiUser & { message: string }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  authLogin(payload: { email: string; password: string }): Promise<FastApiTokenResponse> {
    return request<FastApiTokenResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  authMe(token: string): Promise<FastApiUser> {
    return request<FastApiUser>('/auth/me', {}, token);
  },
};
