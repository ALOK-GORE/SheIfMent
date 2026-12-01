import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeInventoryMetrics,
  extractApiErrorDetail,
  normalizeProductsPage,
  parseProductQuery,
  validateCategoryName,
  validateFastApiLogin,
  validateFastApiRegister,
  validateProductPayload,
  validateTagName,
} from './validation.ts';

test('validateProductPayload trims strings and accepts valid product data', () => {
  const res = validateProductPayload({
    name: '  Studio Monitor  ',
    description: '  Near-field reference speaker  ',
    price: 249.995,
    quantity: 12,
    category_id: 2,
  });

  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.data.name, 'Studio Monitor');
    assert.equal(res.data.description, 'Near-field reference speaker');
    assert.equal(res.data.price, 250);
    assert.equal(res.data.quantity, 12);
    assert.equal(res.data.category_id, 2);
  }
});

test('validateProductPayload rejects invalid bounds matching original Pydantic rules', () => {
  assert.equal(
    validateProductPayload({
      name: '',
      description: 'Valid',
      price: 10,
      quantity: 1,
      category_id: 1,
    }).ok,
    false
  );

  assert.equal(
    validateProductPayload({
      name: 'a'.repeat(31),
      description: 'Valid',
      price: 10,
      quantity: 1,
      category_id: 1,
    }).ok,
    false
  );

  assert.equal(
    validateProductPayload({
      name: 'Valid',
      description: 'Valid',
      price: 0,
      quantity: 1,
      category_id: 1,
    }).ok,
    false
  );

  assert.equal(
    validateProductPayload({
      name: 'Valid',
      description: 'Valid',
      price: 10,
      quantity: -1,
      category_id: 1,
    }).ok,
    false
  );
});

test('validateCategoryName and validateTagName enforce length constraints', () => {
  const catOk = validateCategoryName({ name: '  Audio  ' });
  assert.equal(catOk.ok, true);
  if (catOk.ok) assert.equal(catOk.data, 'Audio');

  assert.equal(validateCategoryName({ name: '   ' }).ok, false);
  assert.equal(validateCategoryName({ name: 'x'.repeat(31) }).ok, false);

  const tagOk = validateTagName({ name: '  wireless-pro  ' });
  assert.equal(tagOk.ok, true);
  if (tagOk.ok) assert.equal(tagOk.data, 'wireless-pro');
  assert.equal(validateTagName({ name: 't'.repeat(51) }).ok, false);
});

test('parseProductQuery handles defaults, filters, and rejects invalid params', () => {
  const def = parseProductQuery({});
  assert.equal(def.ok, true);
  if (def.ok) {
    assert.equal(def.data.skip, 0);
    assert.equal(def.data.limit, 20);
    assert.equal(def.data.category_id, undefined);
    assert.equal(def.data.max_price, undefined);
  }

  const filtered = parseProductQuery({
    skip: '5',
    limit: '10',
    category_id: '3',
    max_price: '199.5',
    search: '  desk  ',
  });
  assert.equal(filtered.ok, true);
  if (filtered.ok) {
    assert.equal(filtered.data.skip, 5);
    assert.equal(filtered.data.limit, 10);
    assert.equal(filtered.data.category_id, 3);
    assert.equal(filtered.data.max_price, 199.5);
    assert.equal(filtered.data.search, 'desk');
  }

  assert.equal(parseProductQuery({ skip: '-1' }).ok, false);
  assert.equal(parseProductQuery({ limit: '101' }).ok, false);
  assert.equal(parseProductQuery({ max_price: '0' }).ok, false);
});

test('computeInventoryMetrics aggregates units, value, and low stock accurately', () => {
  const metrics = computeInventoryMetrics([
    {
      id: 1,
      name: 'Item A',
      description: 'Desc A',
      price: 100,
      quantity: 3,
      category_id: 1,
      category: { id: 1, name: 'Audio' },
      tags: [],
    },
    {
      id: 2,
      name: 'Item B',
      description: 'Desc B',
      price: 50.5,
      quantity: 10,
      category_id: 1,
      category: { id: 1, name: 'Audio' },
      tags: [],
    },
  ]);

  assert.equal(metrics.totalProducts, 2);
  assert.equal(metrics.totalUnits, 13);
  assert.equal(metrics.totalValue, 805);
  assert.equal(metrics.lowStockCount, 1);

  const emptyMetrics = computeInventoryMetrics([]);
  assert.equal(emptyMetrics.totalProducts, 0);
  assert.equal(emptyMetrics.totalUnits, 0);
  assert.equal(emptyMetrics.totalValue, 0);
  assert.equal(emptyMetrics.lowStockCount, 0);
});

test('validateFastApiLogin and validateFastApiRegister enforce FastAPI user rules', () => {
  const loginOk = validateFastApiLogin({ email: '  Dev@Example.com ', password: 'secret' });
  assert.equal(loginOk.ok, true);
  if (loginOk.ok) {
    assert.equal(loginOk.data.email, 'dev@example.com');
  }
  assert.equal(validateFastApiLogin({ email: 'bad-email', password: 'secret' }).ok, false);
  assert.equal(validateFastApiLogin({ email: 'a@b.com', password: '' }).ok, false);

  const regOk = validateFastApiRegister({
    username: '  alok  ',
    email: 'Alok@Example.com',
    password: 'password123',
  });
  assert.equal(regOk.ok, true);
  if (regOk.ok) {
    assert.equal(regOk.data.username, 'alok');
    assert.equal(regOk.data.email, 'alok@example.com');
  }
  assert.equal(
    validateFastApiRegister({ username: 'a', email: 'a@b.com', password: 'password123' }).ok,
    false
  );
  assert.equal(
    validateFastApiRegister({ username: 'alok', email: 'a@b.com', password: 'short' }).ok,
    false
  );
});

test('extractApiErrorDetail handles FastAPI string and 422 validation array errors', () => {
  assert.equal(extractApiErrorDetail({ detail: 'Invalid email or password' }, 401), 'Invalid email or password');
  assert.equal(
    extractApiErrorDetail({ detail: [{ msg: 'String should have at least 8 characters' }] }, 422),
    'String should have at least 8 characters'
  );
  assert.equal(extractApiErrorDetail(null, 500), 'Request failed with status 500');
});

test('normalizeProductsPage detects next pages for FastAPI array responses and Express objects', () => {
  const makeProduct = (id: number) => ({
    id,
    name: `Item ${id}`,
    description: `Desc ${id}`,
    price: 10,
    quantity: 5,
    category_id: 1,
    category: { id: 1, name: 'Audio' },
    tags: [],
  });

  // FastAPI limit+1 probe: 11 items returned when page size is 10 -> hasMore = true, items trimmed to 10
  const page1 = normalizeProductsPage(
    Array.from({ length: 11 }, (_, i) => makeProduct(i + 1)),
    0,
    10
  );
  assert.equal(page1.items.length, 10);
  assert.equal(page1.hasMore, true);
  assert.equal(page1.totalIsExact, false);

  // FastAPI final page: 1 item returned at skip=10 -> hasMore = false, exact total = 11
  const page2 = normalizeProductsPage([makeProduct(11)], 10, 10);
  assert.equal(page2.items.length, 1);
  assert.equal(page2.hasMore, false);
  assert.equal(page2.total, 11);
  assert.equal(page2.totalIsExact, true);

  // Express paginated object
  const expressPage = normalizeProductsPage(
    {
      items: Array.from({ length: 10 }, (_, i) => makeProduct(i + 1)),
      total: 11,
      skip: 0,
      limit: 10,
    },
    0,
    10
  );
  assert.equal(expressPage.hasMore, true);
  assert.equal(expressPage.total, 11);
  assert.equal(expressPage.totalIsExact, true);
});

