import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  CategoryResponse,
  PaginatedProductsResponse,
  ProductFilterParams,
  ProductPayload,
  ProductResponse,
  TagResponse,
} from '../types/inventory.ts';

export interface StoredUser {
  id: number;
  username: string;
  email: string;
  hashedPassword: string;
  isActive: boolean;
}

interface StoredCategory {
  id: number;
  userId: number;
  name: string;
}

interface StoredTag {
  id: number;
  userId: number;
  name: string;
}

interface StoredProduct {
  id: number;
  userId: number;
  name: string;
  description: string;
  price: number;
  quantity: number;
  categoryId: number;
  tagIds: number[];
}

interface LocalStoreState {
  nextUserId: number;
  nextCategoryId: number;
  nextTagId: number;
  nextProductId: number;
  users: StoredUser[];
  categories: StoredCategory[];
  tags: StoredTag[];
  products: StoredProduct[];
}

const STORE_FILE = path.join(os.tmpdir(), 'sheifment-preview-store.json');

function createEmptyState(): LocalStoreState {
  return {
    nextUserId: 1,
    nextCategoryId: 1,
    nextTagId: 1,
    nextProductId: 1,
    users: [],
    categories: [],
    tags: [],
    products: [],
  };
}

function loadState(): LocalStoreState {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LocalStoreState>;
      if (
        Array.isArray(parsed.users) &&
        Array.isArray(parsed.categories) &&
        Array.isArray(parsed.tags) &&
        Array.isArray(parsed.products)
      ) {
        return {
          nextUserId: parsed.nextUserId ?? 1,
          nextCategoryId: parsed.nextCategoryId ?? 1,
          nextTagId: parsed.nextTagId ?? 1,
          nextProductId: parsed.nextProductId ?? 1,
          users: parsed.users,
          categories: parsed.categories,
          tags: parsed.tags,
          products: parsed.products,
        };
      }
    }
  } catch {
    // Fall back to a fresh empty store if the temp file is unreadable
  }
  return createEmptyState();
}

const state: LocalStoreState = loadState();

function persistState() {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(state), 'utf8');
  } catch {
    // Keep operating in memory if disk write is unavailable
  }
}

export class LocalConflictError extends Error {
  status = 409;
  constructor(message: string) {
    super(message);
    this.name = 'LocalConflictError';
  }
}

export class LocalNotFoundError extends Error {
  status = 404;
  constructor(message: string) {
    super(message);
    this.name = 'LocalNotFoundError';
  }
}

// Users
export function localGetUserByEmail(email: string): StoredUser | null {
  const normalized = email.trim().toLowerCase();
  return state.users.find((u) => u.email === normalized) ?? null;
}

export function localGetUserByUsername(username: string): StoredUser | null {
  const normalized = username.trim();
  return state.users.find((u) => u.username === normalized) ?? null;
}

export function localGetUserById(userId: number): StoredUser | null {
  return state.users.find((u) => u.id === userId) ?? null;
}

export function localCreateUser(
  username: string,
  email: string,
  hashedPassword: string
): StoredUser {
  const cleanEmail = email.trim().toLowerCase();
  const cleanUsername = username.trim();
  if (localGetUserByEmail(cleanEmail)) {
    throw new LocalConflictError('Email is already registered');
  }
  if (localGetUserByUsername(cleanUsername)) {
    throw new LocalConflictError('Username is already taken');
  }
  const user: StoredUser = {
    id: state.nextUserId++,
    username: cleanUsername,
    email: cleanEmail,
    hashedPassword,
    isActive: true,
  };
  state.users.push(user);
  persistState();
  return user;
}

// Helpers
function toProductResponse(p: StoredProduct): ProductResponse {
  const cat = state.categories.find((c) => c.id === p.categoryId && c.userId === p.userId);
  const tagList = p.tagIds
    .map((tid) => state.tags.find((t) => t.id === tid && t.userId === p.userId))
    .filter((t): t is StoredTag => Boolean(t))
    .sort((a, b) => a.id - b.id)
    .map((t) => ({ id: t.id, name: t.name }));

  return {
    id: p.id,
    name: p.name,
    description: p.description,
    price: p.price,
    quantity: p.quantity,
    category_id: p.categoryId,
    category: cat ? { id: cat.id, name: cat.name } : { id: p.categoryId, name: 'Unknown' },
    tags: tagList,
  };
}

// Products
export function localListProducts(
  userId: number,
  params: ProductFilterParams
): PaginatedProductsResponse {
  const searchTerm = params.search?.trim().toLowerCase() || '';
  const filtered = state.products
    .filter((p) => p.userId === userId)
    .filter((p) => (params.category_id !== undefined ? p.categoryId === params.category_id : true))
    .filter((p) => (params.max_price !== undefined ? p.price <= params.max_price : true))
    .map(toProductResponse)
    .filter((p) => {
      if (!searchTerm) return true;
      return (
        p.name.toLowerCase().includes(searchTerm) ||
        p.description.toLowerCase().includes(searchTerm) ||
        p.category.name.toLowerCase().includes(searchTerm) ||
        p.tags.some((t) => t.name.toLowerCase().includes(searchTerm))
      );
    })
    .sort((a, b) => a.id - b.id);

  const items = filtered.slice(params.skip, params.skip + params.limit);
  return {
    items,
    total: filtered.length,
    skip: params.skip,
    limit: params.limit,
  };
}

export function localGetProductById(userId: number, productId: number): ProductResponse | null {
  const found = state.products.find((p) => p.id === productId && p.userId === userId);
  return found ? toProductResponse(found) : null;
}

export function localCreateProduct(userId: number, payload: ProductPayload): ProductResponse {
  const cat = state.categories.find((c) => c.id === payload.category_id && c.userId === userId);
  if (!cat) {
    throw new LocalNotFoundError('Category not found');
  }
  const created: StoredProduct = {
    id: state.nextProductId++,
    userId,
    name: payload.name,
    description: payload.description,
    price: payload.price,
    quantity: payload.quantity,
    categoryId: payload.category_id,
    tagIds: [],
  };
  state.products.push(created);
  persistState();
  return toProductResponse(created);
}

export function localUpdateProduct(
  userId: number,
  productId: number,
  payload: ProductPayload
): ProductResponse {
  const cat = state.categories.find((c) => c.id === payload.category_id && c.userId === userId);
  if (!cat) {
    throw new LocalNotFoundError('Category not found');
  }
  const existing = state.products.find((p) => p.id === productId && p.userId === userId);
  if (!existing) {
    throw new LocalNotFoundError('Product not found');
  }
  existing.name = payload.name;
  existing.description = payload.description;
  existing.price = payload.price;
  existing.quantity = payload.quantity;
  existing.categoryId = payload.category_id;
  persistState();
  return toProductResponse(existing);
}

export function localDeleteProduct(userId: number, productId: number): void {
  const idx = state.products.findIndex((p) => p.id === productId && p.userId === userId);
  if (idx === -1) {
    throw new LocalNotFoundError('Product not found');
  }
  state.products.splice(idx, 1);
  persistState();
}

export function localAttachTagToProduct(
  userId: number,
  productId: number,
  tagId: number
): ProductResponse {
  const tag = state.tags.find((t) => t.id === tagId && t.userId === userId);
  if (!tag) {
    throw new LocalNotFoundError('Tag not found');
  }
  const product = state.products.find((p) => p.id === productId && p.userId === userId);
  if (!product) {
    throw new LocalNotFoundError('Product not found');
  }
  if (!product.tagIds.includes(tagId)) {
    product.tagIds.push(tagId);
    persistState();
  }
  return toProductResponse(product);
}

export function localDetachTagFromProduct(
  userId: number,
  productId: number,
  tagId: number
): ProductResponse {
  const product = state.products.find((p) => p.id === productId && p.userId === userId);
  if (!product) {
    throw new LocalNotFoundError('Product not found');
  }
  product.tagIds = product.tagIds.filter((id) => id !== tagId);
  persistState();
  return toProductResponse(product);
}

// Categories
export function localListCategories(userId: number): CategoryResponse[] {
  return state.categories
    .filter((c) => c.userId === userId)
    .sort((a, b) => a.id - b.id)
    .map((cat) => ({
      id: cat.id,
      name: cat.name,
      products: state.products
        .filter((p) => p.userId === userId && p.categoryId === cat.id)
        .sort((a, b) => a.id - b.id)
        .map((p) => ({ id: p.id, name: p.name, price: p.price })),
    }));
}

export function localGetCategoryById(userId: number, categoryId: number): CategoryResponse | null {
  const cat = state.categories.find((c) => c.id === categoryId && c.userId === userId);
  if (!cat) return null;
  return {
    id: cat.id,
    name: cat.name,
    products: state.products
      .filter((p) => p.userId === userId && p.categoryId === cat.id)
      .sort((a, b) => a.id - b.id)
      .map((p) => ({ id: p.id, name: p.name, price: p.price })),
  };
}

export function localCreateCategory(userId: number, name: string): CategoryResponse {
  const exists = state.categories.some((c) => c.userId === userId && c.name === name);
  if (exists) {
    throw new LocalConflictError('Category name already exists');
  }
  const created: StoredCategory = {
    id: state.nextCategoryId++,
    userId,
    name,
  };
  state.categories.push(created);
  persistState();
  return { id: created.id, name: created.name, products: [] };
}

export function localUpdateCategory(
  userId: number,
  categoryId: number,
  name: string
): CategoryResponse {
  const cat = state.categories.find((c) => c.id === categoryId && c.userId === userId);
  if (!cat) {
    throw new LocalNotFoundError('Category not found');
  }
  const duplicate = state.categories.some(
    (c) => c.userId === userId && c.id !== categoryId && c.name === name
  );
  if (duplicate) {
    throw new LocalConflictError('Category name already exists');
  }
  cat.name = name;
  persistState();
  return localGetCategoryById(userId, categoryId)!;
}

export function localDeleteCategory(userId: number, categoryId: number): void {
  const idx = state.categories.findIndex((c) => c.id === categoryId && c.userId === userId);
  if (idx === -1) {
    throw new LocalNotFoundError('Category not found');
  }
  const hasProducts = state.products.some(
    (p) => p.userId === userId && p.categoryId === categoryId
  );
  if (hasProducts) {
    throw new LocalConflictError('Cannot delete a category that still has products');
  }
  state.categories.splice(idx, 1);
  persistState();
}

// Tags
export function localListTags(userId: number): TagResponse[] {
  return state.tags
    .filter((t) => t.userId === userId)
    .sort((a, b) => a.id - b.id)
    .map((tag) => ({
      id: tag.id,
      name: tag.name,
      products: state.products
        .filter((p) => p.userId === userId && p.tagIds.includes(tag.id))
        .sort((a, b) => a.id - b.id)
        .map((p) => ({ id: p.id, name: p.name, price: p.price })),
    }));
}

export function localGetTagById(userId: number, tagId: number): TagResponse | null {
  const tag = state.tags.find((t) => t.id === tagId && t.userId === userId);
  if (!tag) return null;
  return {
    id: tag.id,
    name: tag.name,
    products: state.products
      .filter((p) => p.userId === userId && p.tagIds.includes(tag.id))
      .sort((a, b) => a.id - b.id)
      .map((p) => ({ id: p.id, name: p.name, price: p.price })),
  };
}

export function localCreateTag(userId: number, name: string): TagResponse {
  const exists = state.tags.some((t) => t.userId === userId && t.name === name);
  if (exists) {
    throw new LocalConflictError('Tag name already exists');
  }
  const created: StoredTag = {
    id: state.nextTagId++,
    userId,
    name,
  };
  state.tags.push(created);
  persistState();
  return { id: created.id, name: created.name, products: [] };
}

export function localDeleteTag(userId: number, tagId: number): void {
  const idx = state.tags.findIndex((t) => t.id === tagId && t.userId === userId);
  if (idx === -1) {
    throw new LocalNotFoundError('Tag not found');
  }
  state.tags.splice(idx, 1);
  for (const product of state.products) {
    if (product.userId === userId && product.tagIds.includes(tagId)) {
      product.tagIds = product.tagIds.filter((id) => id !== tagId);
    }
  }
  persistState();
}
