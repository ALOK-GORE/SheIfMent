import 'dotenv/config';
import express, { Request, Response } from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AuthRequest, requireAuth } from './src/middleware/auth.ts';
import { createAccessToken, verifyPassword } from './src/lib/auth-crypto.ts';
import { createUser, getUserByEmail, getUserByUsername } from './src/db/users.ts';
import { LocalConflictError } from './src/db/localStore.ts';
import {
  attachTagToProduct,
  ConflictError,
  createCategory,
  createProduct,
  createTag,
  deleteCategory,
  deleteProduct,
  deleteTag,
  detachTagFromProduct,
  getCategoryById,
  getProductById,
  getTagById,
  listCategories,
  listProducts,
  listTags,
  NotFoundError,
  updateCategory,
  updateProduct,
} from './src/db/inventory.ts';
import {
  parsePositiveInt,
  parseProductQuery,
  validateCategoryName,
  validateFastApiLogin,
  validateFastApiRegister,
  validateProductPayload,
  validateTagName,
} from './src/lib/validation.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const allowedCorsOrigins = (
  process.env.CORS_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173'
)
  .split(',')
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);

app.use(
  cors((req, callback) => {
    const origin = req.headers.origin?.replace(/\/$/, '');
    const host = req.headers.host;
    const isSameHost =
      Boolean(origin && host) && (origin === `https://${host}` || origin === `http://${host}`);

    if (!origin || isSameHost || allowedCorsOrigins.includes(origin)) {
      callback(null, { origin: true, credentials: true });
    } else {
      callback(null, { origin: false });
    }
  })
);
app.use(express.json());

function handleRouteError(res: Response, error: unknown, fallbackMessage: string) {
  if (error instanceof NotFoundError) {
    return res.status(404).json({ detail: error.message });
  }
  if (error instanceof ConflictError || error instanceof LocalConflictError) {
    return res.status(409).json({ detail: error.message });
  }
  console.error(fallbackMessage, error);
  return res.status(500).json({ detail: fallbackMessage });
}

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'SheIfMent Inventory API' });
});

// Authentication (Name + Email syntax + Hashed Password)
app.post('/api/auth/register', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { username?: string; email?: string; password?: string };
  const validated = validateFastApiRegister({
    username: typeof body.username === 'string' ? body.username : '',
    email: typeof body.email === 'string' ? body.email : '',
    password: typeof body.password === 'string' ? body.password : '',
  });
  if (!validated.ok) {
    return res.status(422).json({ detail: validated.error });
  }
  try {
    if (await getUserByEmail(validated.data.email)) {
      return res.status(409).json({ detail: 'Email is already registered' });
    }
    if (await getUserByUsername(validated.data.username)) {
      return res.status(409).json({ detail: 'Username is already taken' });
    }
    const created = await createUser(
      validated.data.username,
      validated.data.email,
      validated.data.password
    );
    return res.status(201).json({
      id: created.id,
      username: created.username,
      email: created.email,
      message: 'User registered successfully',
    });
  } catch (error) {
    return handleRouteError(res, error, 'Failed to register account.');
  }
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { email?: string; password?: string };
  const validated = validateFastApiLogin({
    email: typeof body.email === 'string' ? body.email : '',
    password: typeof body.password === 'string' ? body.password : '',
  });
  if (!validated.ok) {
    return res.status(422).json({ detail: validated.error });
  }
  try {
    const user = await getUserByEmail(validated.data.email);
    if (!user || !verifyPassword(validated.data.password, user.hashedPassword)) {
      return res.status(401).json({ detail: 'Invalid email or password' });
    }
    if (!user.isActive) {
      return res.status(403).json({ detail: 'User account is inactive' });
    }
    return res.json({
      access_token: createAccessToken(user.id),
      token_type: 'bearer',
    });
  } catch (error) {
    return handleRouteError(res, error, 'Failed to sign in.');
  }
});

// Current authenticated user
app.get('/api/auth/me', requireAuth, (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    return res.status(401).json({ detail: 'Not authenticated' });
  }
  return res.json({
    id: req.dbUser.id,
    username: req.dbUser.username,
    email: req.dbUser.email,
    is_active: req.dbUser.isActive,
  });
});

// Products (strictly scoped to authenticated user)
app.get('/api/products', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = parseProductQuery(req.query as Record<string, unknown>);
  if (!parsed.ok) {
    return res.status(422).json({ detail: parsed.error });
  }
  try {
    const data = await listProducts(req.dbUser!.id, parsed.data);
    return res.json(data);
  } catch (error) {
    return handleRouteError(res, error, 'Failed to fetch products.');
  }
});

app.get('/api/products/:productId', requireAuth, async (req: AuthRequest, res: Response) => {
  const idRes = parsePositiveInt(req.params.productId, 'product_id');
  if (!idRes.ok) {
    return res.status(422).json({ detail: idRes.error });
  }
  try {
    const product = await getProductById(req.dbUser!.id, idRes.data);
    if (!product) {
      return res.status(404).json({ detail: 'Product not found' });
    }
    return res.json(product);
  } catch (error) {
    return handleRouteError(res, error, 'Failed to fetch product.');
  }
});

app.post('/api/products', requireAuth, async (req: AuthRequest, res: Response) => {
  const validated = validateProductPayload(req.body);
  if (!validated.ok) {
    return res.status(422).json({ detail: validated.error });
  }
  try {
    const created = await createProduct(req.dbUser!.id, validated.data);
    return res.status(201).json(created);
  } catch (error) {
    return handleRouteError(res, error, 'Failed to create product.');
  }
});

app.put('/api/products/:productId', requireAuth, async (req: AuthRequest, res: Response) => {
  const idRes = parsePositiveInt(req.params.productId, 'product_id');
  if (!idRes.ok) {
    return res.status(422).json({ detail: idRes.error });
  }
  const validated = validateProductPayload(req.body);
  if (!validated.ok) {
    return res.status(422).json({ detail: validated.error });
  }
  try {
    const updated = await updateProduct(req.dbUser!.id, idRes.data, validated.data);
    return res.json(updated);
  } catch (error) {
    return handleRouteError(res, error, 'Failed to update product.');
  }
});

app.delete('/api/products/:productId', requireAuth, async (req: AuthRequest, res: Response) => {
  const idRes = parsePositiveInt(req.params.productId, 'product_id');
  if (!idRes.ok) {
    return res.status(422).json({ detail: idRes.error });
  }
  try {
    await deleteProduct(req.dbUser!.id, idRes.data);
    return res.status(204).send();
  } catch (error) {
    return handleRouteError(res, error, 'Failed to delete product.');
  }
});

app.post(
  '/api/products/:productId/tags/:tagId',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    const productIdRes = parsePositiveInt(req.params.productId, 'product_id');
    const tagIdRes = parsePositiveInt(req.params.tagId, 'tag_id');
    if (!productIdRes.ok) {
      return res.status(422).json({ detail: productIdRes.error });
    }
    if (!tagIdRes.ok) {
      return res.status(422).json({ detail: tagIdRes.error });
    }
    try {
      const updated = await attachTagToProduct(req.dbUser!.id, productIdRes.data, tagIdRes.data);
      return res.json(updated);
    } catch (error) {
      return handleRouteError(res, error, 'Failed to attach tag to product.');
    }
  }
);

app.delete(
  '/api/products/:productId/tags/:tagId',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    const productIdRes = parsePositiveInt(req.params.productId, 'product_id');
    const tagIdRes = parsePositiveInt(req.params.tagId, 'tag_id');
    if (!productIdRes.ok) {
      return res.status(422).json({ detail: productIdRes.error });
    }
    if (!tagIdRes.ok) {
      return res.status(422).json({ detail: tagIdRes.error });
    }
    try {
      const updated = await detachTagFromProduct(req.dbUser!.id, productIdRes.data, tagIdRes.data);
      return res.json(updated);
    } catch (error) {
      return handleRouteError(res, error, 'Failed to remove tag from product.');
    }
  }
);

// Categories (strictly scoped to authenticated user)
app.get('/api/categories', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const items = await listCategories(req.dbUser!.id);
    return res.json(items);
  } catch (error) {
    return handleRouteError(res, error, 'Failed to fetch categories.');
  }
});

app.get('/api/categories/:categoryId', requireAuth, async (req: AuthRequest, res: Response) => {
  const idRes = parsePositiveInt(req.params.categoryId, 'category_id');
  if (!idRes.ok) {
    return res.status(422).json({ detail: idRes.error });
  }
  try {
    const category = await getCategoryById(req.dbUser!.id, idRes.data);
    if (!category) {
      return res.status(404).json({ detail: 'Category not found' });
    }
    return res.json(category);
  } catch (error) {
    return handleRouteError(res, error, 'Failed to fetch category.');
  }
});

app.post('/api/categories', requireAuth, async (req: AuthRequest, res: Response) => {
  const validated = validateCategoryName(req.body);
  if (!validated.ok) {
    return res.status(422).json({ detail: validated.error });
  }
  try {
    const created = await createCategory(req.dbUser!.id, validated.data);
    return res.status(201).json(created);
  } catch (error) {
    return handleRouteError(res, error, 'Failed to create category.');
  }
});

app.put('/api/categories/:categoryId', requireAuth, async (req: AuthRequest, res: Response) => {
  const idRes = parsePositiveInt(req.params.categoryId, 'category_id');
  if (!idRes.ok) {
    return res.status(422).json({ detail: idRes.error });
  }
  const validated = validateCategoryName(req.body);
  if (!validated.ok) {
    return res.status(422).json({ detail: validated.error });
  }
  try {
    const updated = await updateCategory(req.dbUser!.id, idRes.data, validated.data);
    return res.json(updated);
  } catch (error) {
    return handleRouteError(res, error, 'Failed to update category.');
  }
});

app.delete('/api/categories/:categoryId', requireAuth, async (req: AuthRequest, res: Response) => {
  const idRes = parsePositiveInt(req.params.categoryId, 'category_id');
  if (!idRes.ok) {
    return res.status(422).json({ detail: idRes.error });
  }
  try {
    await deleteCategory(req.dbUser!.id, idRes.data);
    return res.status(204).send();
  } catch (error) {
    return handleRouteError(res, error, 'Failed to delete category.');
  }
});

// Tags (strictly scoped to authenticated user)
app.get('/api/tags', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const items = await listTags(req.dbUser!.id);
    return res.json(items);
  } catch (error) {
    return handleRouteError(res, error, 'Failed to fetch tags.');
  }
});

app.get('/api/tags/:tagId', requireAuth, async (req: AuthRequest, res: Response) => {
  const idRes = parsePositiveInt(req.params.tagId, 'tag_id');
  if (!idRes.ok) {
    return res.status(422).json({ detail: idRes.error });
  }
  try {
    const tag = await getTagById(req.dbUser!.id, idRes.data);
    if (!tag) {
      return res.status(404).json({ detail: 'Tag not found' });
    }
    return res.json(tag);
  } catch (error) {
    return handleRouteError(res, error, 'Failed to fetch tag.');
  }
});

app.post('/api/tags', requireAuth, async (req: AuthRequest, res: Response) => {
  const validated = validateTagName(req.body);
  if (!validated.ok) {
    return res.status(422).json({ detail: validated.error });
  }
  try {
    const created = await createTag(req.dbUser!.id, validated.data);
    return res.status(201).json(created);
  } catch (error) {
    return handleRouteError(res, error, 'Failed to create tag.');
  }
});

app.delete('/api/tags/:tagId', requireAuth, async (req: AuthRequest, res: Response) => {
  const idRes = parsePositiveInt(req.params.tagId, 'tag_id');
  if (!idRes.ok) {
    return res.status(422).json({ detail: idRes.error });
  }
  try {
    await deleteTag(req.dbUser!.id, idRes.data);
    return res.status(204).send();
  } catch (error) {
    return handleRouteError(res, error, 'Failed to delete tag.');
  }
});

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const NO_WS_VITE_CLIENT_SHIM = `
const sheetsMap = new Map();
if ('document' in globalThis) {
  document.querySelectorAll('style[data-vite-dev-id]').forEach((el) => {
    sheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
}
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
  } else {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`;

const DEMO_REVIEWER = {
  username: 'Demo Reviewer',
  email: 'demo@sheifment.test',
  password: 'Demo@1234',
  categories: ['Audio', 'Peripherals', 'Storage', 'Lighting'],
  tags: ['wireless', 'usb-c', 'bestseller', 'compact', 'ergonomic', 'low-stock'],
  products: [
    {
      name: 'Studio Monitor Pair',
      description: '5-inch active near-field reference monitors for desk mixing.',
      price: 299.0,
      quantity: 14,
      category: 'Audio',
      tags: ['bestseller'],
    },
    {
      name: 'USB-C Condenser Mic',
      description: 'Cardioid broadcast microphone with hardware mute switch.',
      price: 129.5,
      quantity: 22,
      category: 'Audio',
      tags: ['usb-c', 'bestseller'],
    },
    {
      name: 'Closed-Back Headphones',
      description: 'Low-impedance tracking headphones with replaceable ear pads.',
      price: 149.0,
      quantity: 4,
      category: 'Audio',
      tags: ['low-stock'],
    },
    {
      name: 'Desktop Audio Interface',
      description: '2-in 2-out 24-bit USB-C audio interface with 48V phantom power.',
      price: 179.0,
      quantity: 9,
      category: 'Audio',
      tags: ['usb-c', 'compact'],
    },
    {
      name: 'Mechanical Keyboard 75%',
      description: 'Hot-swappable aluminum tactile keyboard with dual-mode wireless.',
      price: 165.0,
      quantity: 18,
      category: 'Peripherals',
      tags: ['wireless', 'usb-c', 'compact'],
    },
    {
      name: 'Vertical Ergonomic Mouse',
      description: 'Wireless sculpted mouse designed to reduce wrist pronation.',
      price: 89.0,
      quantity: 31,
      category: 'Peripherals',
      tags: ['wireless', 'ergonomic'],
    },
    {
      name: 'Aluminum Laptop Stand',
      description: 'Machined riser with ventilated tray and cable routing channel.',
      price: 64.0,
      quantity: 3,
      category: 'Peripherals',
      tags: ['ergonomic', 'low-stock'],
    },
    {
      name: '4K Webcam Pro',
      description: 'Auto-framing desk webcam with dual noise-reducing microphones.',
      price: 119.99,
      quantity: 15,
      category: 'Peripherals',
      tags: ['usb-c', 'bestseller'],
    },
    {
      name: 'NVMe External SSD 2TB',
      description: 'Rugged 10Gbps USB-C portable drive for media and backups.',
      price: 189.99,
      quantity: 11,
      category: 'Storage',
      tags: ['usb-c', 'compact', 'bestseller'],
    },
    {
      name: 'USB-C Hub 8-in-1',
      description: '4K HDMI, Gigabit Ethernet, SD reader, and 100W pass-through.',
      price: 54.0,
      quantity: 27,
      category: 'Storage',
      tags: ['usb-c', 'compact'],
    },
    {
      name: 'Desktop RAID Enclosure',
      description: 'Dual-bay aluminum drive dock with hardware RAID 0 and RAID 1.',
      price: 249.5,
      quantity: 5,
      category: 'Storage',
      tags: ['usb-c', 'low-stock'],
    },
    {
      name: 'Monitor Light Bar',
      description: 'Asymmetric glare-free desk lamp with wireless dimmer puck.',
      price: 109.0,
      quantity: 16,
      category: 'Lighting',
      tags: ['wireless', 'bestseller'],
    },
    {
      name: 'Desk LED Key Light',
      description: 'Bi-color studio fill light with clamp mount for video calls.',
      price: 139.0,
      quantity: 5,
      category: 'Lighting',
      tags: ['compact', 'low-stock'],
    },
    {
      name: 'Smart Ambient Strip',
      description: 'Cuttable RGBWW desk bias light strip with USB-C power cable.',
      price: 39.99,
      quantity: 40,
      category: 'Lighting',
      tags: ['usb-c', 'wireless'],
    },
  ],
};

async function ensureDemoReviewerAccount() {
  try {
    let demoUser = await getUserByEmail(DEMO_REVIEWER.email);
    if (!demoUser) {
      demoUser = await createUser(
        DEMO_REVIEWER.username,
        DEMO_REVIEWER.email,
        DEMO_REVIEWER.password
      );
    } else {
      const [existingCats, existingTags, existingProds] = await Promise.all([
        listCategories(demoUser.id),
        listTags(demoUser.id),
        listProducts(demoUser.id, { skip: 0, limit: 1 }),
      ]);
      if (existingCats.length > 0 || existingTags.length > 0 || existingProds.total > 0) {
        return;
      }
    }

    const categoryIds = new Map<string, number>();
    for (const name of DEMO_REVIEWER.categories) {
      const cat = await createCategory(demoUser.id, name);
      categoryIds.set(name, cat.id);
    }

    const tagIds = new Map<string, number>();
    for (const name of DEMO_REVIEWER.tags) {
      const tag = await createTag(demoUser.id, name);
      tagIds.set(name, tag.id);
    }

    for (const item of DEMO_REVIEWER.products) {
      const catId = categoryIds.get(item.category);
      if (!catId) continue;
      const product = await createProduct(demoUser.id, {
        name: item.name,
        description: item.description,
        price: item.price,
        quantity: item.quantity,
        category_id: catId,
      });
      for (const tagName of item.tags) {
        const tagId = tagIds.get(tagName);
        if (tagId) {
          await attachTagToProduct(demoUser.id, product.id, tagId);
        }
      }
    }
  } catch (error) {
    console.error('Demo reviewer seed skipped:', error);
  }
}

async function startServer() {
  await ensureDemoReviewerAccount();

  if (!isProduction) {
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(NO_WS_VITE_CLIENT_SHIM);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SheIfMent server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
