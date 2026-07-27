/**
 * A minimal in-memory stand-in for the Vendure Shop API.
 *
 * The storefront talks to Vendure over a single GraphQL endpoint. For local
 * testing we don't want to depend on the public demo server (network flakiness,
 * shared mutable state, rate limits), so this server implements just the
 * operations the storefront actually issues, with the same response shapes.
 *
 * Operations are dispatched on the GraphQL *operation name*, which the
 * storefront always sends (every query/mutation in app/providers is named).
 */
import { createServer } from 'node:http';

const AUTH_TOKEN = 'mock-vendure-auth-token';

/** Deterministic catalogue fixtures. */
const COLLECTIONS = [
  { id: '1', name: 'Electronics', slug: 'electronics' },
  { id: '2', name: 'Computers', slug: 'computers' },
  { id: '3', name: 'Home & Garden', slug: 'home-garden' },
];

const PRODUCTS = [
  {
    id: '1',
    name: 'Laptop',
    slug: 'laptop',
    description: 'A great laptop for testing.',
    collectionSlugs: ['electronics', 'computers'],
    variants: [
      {
        id: '1',
        name: 'Laptop 13 inch 8GB',
        priceWithTax: 155880,
        price: 129900,
        currencyCode: 'USD',
        sku: 'L2201308',
        stockLevel: 'IN_STOCK',
      },
      {
        id: '2',
        name: 'Laptop 15 inch 16GB',
        priceWithTax: 275880,
        price: 229900,
        currencyCode: 'USD',
        sku: 'L2201516',
        stockLevel: 'IN_STOCK',
      },
    ],
  },
  {
    id: '2',
    name: 'Tablet',
    slug: 'tablet',
    description: 'A great tablet for testing.',
    collectionSlugs: ['electronics'],
    variants: [
      {
        id: '3',
        name: 'Tablet 32GB',
        priceWithTax: 39900,
        price: 33250,
        currencyCode: 'USD',
        sku: 'T32',
        stockLevel: 'IN_STOCK',
      },
    ],
  },
  {
    id: '3',
    name: 'Garden Spade',
    slug: 'garden-spade',
    description: 'A sturdy spade.',
    collectionSlugs: ['home-garden'],
    variants: [
      {
        id: '4',
        name: 'Garden Spade',
        priceWithTax: 1990,
        price: 1658,
        currencyCode: 'USD',
        sku: 'GS1',
        stockLevel: 'IN_STOCK',
      },
    ],
  },
];

const CUSTOMER = {
  id: '1',
  title: 'Mr',
  firstName: 'Test',
  lastName: 'Customer',
  phoneNumber: '1234556',
  emailAddress: 'test@vendure.io',
};
const CUSTOMER_PASSWORD = 'test';

function asset(id, name) {
  return { id, preview: `https://mock.assets.local/${name}.jpg`, name, source: `https://mock.assets.local/${name}.jpg` };
}

function findVariant(variantId) {
  for (const product of PRODUCTS) {
    const variant = product.variants.find((v) => v.id === String(variantId));
    if (variant) return { product, variant };
  }
  return undefined;
}

/**
 * Sessions are keyed by the bearer token the storefront sends back to us.
 * Each session holds the active order and whether the user is authenticated,
 * mirroring how Vendure ties an order to a session.
 */
const sessions = new Map();
let orderIdCounter = 1;
let orderLineIdCounter = 1;

function getSession(token) {
  if (token && sessions.has(token)) return sessions.get(token);
  return undefined;
}

function createSession() {
  const token = `${AUTH_TOKEN}-${sessions.size + 1}`;
  const session = { token, order: undefined, authenticated: false };
  sessions.set(token, session);
  return session;
}

function newOrder() {
  return {
    __typename: 'Order',
    id: String(orderIdCounter++),
    code: `MOCKORDER${String(orderIdCounter).padStart(6, '0')}`,
    active: true,
    createdAt: '2024-01-01T00:00:00.000Z',
    state: 'AddingItems',
    currencyCode: 'USD',
    lines: [],
    customer: null,
    shippingAddress: {
      fullName: null, streetLine1: null, streetLine2: null, company: null,
      city: null, province: null, postalCode: null, countryCode: null, phoneNumber: null,
    },
    shippingLines: [],
    payments: [],
    shippingMethodId: undefined,
  };
}

/** Recompute derived money/quantity fields the way Vendure does. */
function serializeOrder(order) {
  if (!order) return null;
  const lines = order.lines.map((line) => {
    const found = findVariant(line.productVariantId);
    const variant = found.variant;
    return {
      id: line.id,
      quantity: line.quantity,
      unitPriceWithTax: variant.priceWithTax,
      linePriceWithTax: variant.priceWithTax * line.quantity,
      discountedLinePriceWithTax: variant.priceWithTax * line.quantity,
      discountedUnitPriceWithTax: variant.priceWithTax,
      fulfillmentLines: [],
      featuredAsset: asset(found.product.id, found.product.slug),
      productVariant: {
        id: variant.id,
        name: variant.name,
        sku: variant.sku,
        price: variant.price,
        priceWithTax: variant.priceWithTax,
        currencyCode: variant.currencyCode,
        product: { id: found.product.id, slug: found.product.slug },
      },
    };
  });
  const subTotalWithTax = lines.reduce((sum, l) => sum + l.linePriceWithTax, 0);
  const subTotal = Math.round(subTotalWithTax / 1.2);
  const shippingWithTax = order.shippingMethodId ? 500 : 0;
  const totalQuantity = lines.reduce((sum, l) => sum + l.quantity, 0);
  return {
    __typename: 'Order',
    id: order.id,
    code: order.code,
    active: order.active,
    createdAt: order.createdAt,
    orderPlacedAt: order.state === 'PaymentSettled' ? '2024-01-01T00:00:00.000Z' : null,
    state: order.state,
    currencyCode: order.currencyCode,
    totalQuantity,
    subTotal,
    subTotalWithTax,
    total: subTotal + shippingWithTax,
    totalWithTax: subTotalWithTax + shippingWithTax,
    taxSummary: [{ description: 'Standard Tax', taxRate: 20, taxBase: subTotal, taxTotal: subTotalWithTax - subTotal }],
    shippingWithTax,
    discounts: [],
    fulfillments: [],
    customer: order.customer,
    shippingAddress: order.shippingAddress,
    shippingLines: order.shippingMethodId
      ? [{ shippingMethod: { id: order.shippingMethodId, name: 'Standard Shipping' }, priceWithTax: shippingWithTax }]
      : [],
    payments: order.payments,
    lines,
  };
}

function detailedProduct(product) {
  return {
    id: product.id,
    name: product.name,
    description: product.description,
    collections: product.collectionSlugs.map((slug) => {
      const c = COLLECTIONS.find((x) => x.slug === slug);
      return { id: c.id, slug: c.slug, name: c.name, breadcrumbs: [{ id: c.id, name: c.name, slug: c.slug }] };
    }),
    facetValues: [{ facet: { id: '1', code: 'category', name: 'category' }, id: '1', code: 'electronics', name: 'Electronics' }],
    featuredAsset: asset(product.id, product.slug),
    assets: [asset(product.id, product.slug)],
    variants: product.variants.map((v) => ({
      id: v.id, name: v.name, priceWithTax: v.priceWithTax, currencyCode: v.currencyCode,
      sku: v.sku, stockLevel: v.stockLevel, featuredAsset: asset(product.id, product.slug),
    })),
  };
}

function searchResults(input) {
  const term = (input?.term ?? '').toLowerCase();
  const collectionSlug = input?.collectionSlug;
  let matches = PRODUCTS.filter((p) => {
    if (term && !p.name.toLowerCase().includes(term)) return false;
    if (collectionSlug && !p.collectionSlugs.includes(collectionSlug)) return false;
    return true;
  });
  const facetValueFilters = input?.facetValueFilters ?? [];
  const requestedFvids = facetValueFilters.flatMap((f) => f?.or ?? []).filter(Boolean);
  if (requestedFvids.length) matches = matches.filter((p) => p.collectionSlugs.includes('electronics'));

  const totalItems = matches.length;
  const skip = input?.skip ?? 0;
  const take = input?.take ?? 25;
  const items = matches.slice(skip, skip + take).map((p) => {
    const prices = p.variants.map((v) => v.priceWithTax);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    return {
      productId: p.id,
      productName: p.name,
      slug: p.slug,
      productAsset: asset(p.id, p.slug),
      currencyCode: 'USD',
      priceWithTax: min === max ? { value: min } : { min, max },
    };
  });
  return {
    totalItems,
    items,
    facetValues: [
      { count: totalItems, facetValue: { id: '1', name: 'Electronics', facet: { id: '1', name: 'category' } } },
      { count: totalItems, facetValue: { id: '3', name: 'Apple', facet: { id: '2', name: 'brand' } } },
    ],
  };
}

const errorResult = (errorCode, message) => ({ __typename: 'ErrorResult', errorCode, message });

/** Handle one GraphQL operation. Returns { data } or { errors }. */
function execute(operationName, variables, session, setAuthToken) {
  const ensureSession = () => {
    if (session) return session;
    const created = createSession();
    setAuthToken(created.token);
    return created;
  };
  const ensureOrder = () => {
    const s = ensureSession();
    if (!s.order) s.order = newOrder();
    return s;
  };

  switch (operationName) {
    case 'activeChannel':
      return { data: { activeChannel: { id: '1', currencyCode: 'USD' } } };

    case 'collections': {
      const items = COLLECTIONS.map((c) => ({
        id: c.id, name: c.name, slug: c.slug,
        parent: { name: '__root_collection__' },
        featuredAsset: asset(c.id, c.slug),
      }));
      return { data: { collections: { items } } };
    }

    case 'collection': {
      const c = COLLECTIONS.find((x) => x.slug === variables?.slug || x.id === variables?.id);
      if (!c) return { data: { collection: null } };
      return {
        data: {
          collection: {
            id: c.id, name: c.name, slug: c.slug,
            breadcrumbs: [{ id: '1', name: '__root_collection__', slug: '__root_collection__' }, { id: c.id, name: c.name, slug: c.slug }],
            children: [],
          },
        },
      };
    }

    case 'search':
    case 'searchFacetValues':
      return { data: { search: searchResults(variables?.input) } };

    case 'product': {
      const p = PRODUCTS.find((x) => x.slug === variables?.slug || x.id === variables?.id);
      return { data: { product: p ? detailedProduct(p) : null } };
    }

    case 'activeCustomer':
    case 'activeCustomerDetails': {
      if (!session?.authenticated) return { data: { activeCustomer: null } };
      const { id, title, firstName, lastName, phoneNumber, emailAddress } = CUSTOMER;
      return {
        data: {
          activeCustomer:
            operationName === 'activeCustomer'
              ? { id, firstName, lastName }
              : { id, title, firstName, lastName, phoneNumber, emailAddress },
        },
      };
    }

    case 'activeCustomerAddresses': {
      if (!session?.authenticated) return { data: { activeCustomer: null } };
      return {
        data: {
          activeCustomer: {
            id: CUSTOMER.id,
            addresses: [{
              id: '1', company: '', fullName: 'Test Customer', streetLine1: '1 Test Street',
              streetLine2: '', city: 'Testville', province: 'TS', postalCode: 'TE5 7ED',
              country: { id: '1', code: 'GB', name: 'United Kingdom' },
              phoneNumber: '1234556', defaultShippingAddress: true, defaultBillingAddress: true,
            }],
          },
        },
      };
    }

    case 'activeCustomerOrderList': {
      if (!session?.authenticated) return { data: { activeCustomer: null } };
      return { data: { activeCustomer: { orders: { totalItems: 0, items: [] } } } };
    }

    case 'activeOrder':
      return { data: { activeOrder: serializeOrder(session?.order) } };

    case 'orderByCode': {
      const match = [...sessions.values()].map((s) => s.order).find((o) => o && o.code === variables?.code);
      return { data: { orderByCode: serializeOrder(match) } };
    }

    case 'addItemToOrder': {
      const found = findVariant(variables?.productVariantId);
      if (!found) return { data: { addItemToOrder: errorResult('ORDER_MODIFICATION_ERROR', 'Variant does not exist') } };
      const quantity = Number(variables?.quantity ?? 0);
      if (!(quantity > 0)) {
        return { data: { addItemToOrder: errorResult('ORDER_MODIFICATION_ERROR', 'Invalid quantity') } };
      }
      const s = ensureOrder();
      const existing = s.order.lines.find((l) => l.productVariantId === String(variables.productVariantId));
      if (existing) existing.quantity += quantity;
      else s.order.lines.push({ id: String(orderLineIdCounter++), productVariantId: String(variables.productVariantId), quantity });
      return { data: { addItemToOrder: serializeOrder(s.order) } };
    }

    case 'adjustOrderLine': {
      const s = ensureOrder();
      const line = s.order.lines.find((l) => l.id === String(variables?.orderLineId));
      if (!line) return { data: { adjustOrderLine: errorResult('ORDER_MODIFICATION_ERROR', 'Line not found') } };
      const quantity = Number(variables?.quantity ?? 0);
      if (quantity <= 0) s.order.lines = s.order.lines.filter((l) => l !== line);
      else line.quantity = quantity;
      return { data: { adjustOrderLine: serializeOrder(s.order) } };
    }

    case 'removeOrderLine': {
      const s = ensureOrder();
      const before = s.order.lines.length;
      s.order.lines = s.order.lines.filter((l) => l.id !== String(variables?.orderLineId));
      if (s.order.lines.length === before) {
        return { data: { removeOrderLine: errorResult('ORDER_MODIFICATION_ERROR', 'Line not found') } };
      }
      return { data: { removeOrderLine: serializeOrder(s.order) } };
    }

    case 'setCustomerForOrder': {
      const s = ensureOrder();
      const input = variables?.input ?? {};
      if (!input.emailAddress) {
        return { data: { setCustomerForOrder: errorResult('NO_ACTIVE_ORDER_ERROR', 'Email required') } };
      }
      s.order.customer = {
        id: '99', firstName: input.firstName ?? '', lastName: input.lastName ?? '', emailAddress: input.emailAddress,
      };
      return { data: { setCustomerForOrder: serializeOrder(s.order) } };
    }

    case 'setOrderShippingAddress': {
      const s = ensureOrder();
      const input = variables?.input ?? {};
      s.order.shippingAddress = {
        fullName: input.fullName ?? null, streetLine1: input.streetLine1 ?? null,
        streetLine2: input.streetLine2 ?? null, company: input.company ?? null,
        city: input.city ?? null, province: input.province ?? null,
        postalCode: input.postalCode ?? null, countryCode: input.countryCode ?? null,
        phoneNumber: input.phoneNumber ?? null,
      };
      return { data: { setOrderShippingAddress: serializeOrder(s.order) } };
    }

    case 'setOrderShippingMethod': {
      const s = ensureOrder();
      const ids = variables?.shippingMethodId;
      const id = Array.isArray(ids) ? ids[0] : ids;
      if (!['1', '2'].includes(String(id))) {
        return { data: { setOrderShippingMethod: errorResult('INELIGIBLE_SHIPPING_METHOD_ERROR', 'Not eligible') } };
      }
      s.order.shippingMethodId = String(id);
      return { data: { setOrderShippingMethod: serializeOrder(s.order) } };
    }

    case 'eligibleShippingMethods':
      return {
        data: {
          eligibleShippingMethods: [
            { id: '1', name: 'Standard Shipping', description: '', metadata: null, price: 500, priceWithTax: 500 },
            { id: '2', name: 'Express Shipping', description: '', metadata: null, price: 1000, priceWithTax: 1000 },
          ],
        },
      };

    case 'eligiblePaymentMethods':
      return {
        data: {
          eligiblePaymentMethods: [
            { id: '1', code: 'standard-payment', name: 'Standard Payment', description: '', eligibilityMessage: null, isEligible: true },
          ],
        },
      };

    case 'availableCountries':
      return {
        data: {
          availableCountries: [
            { id: '1', name: 'United Kingdom', code: 'GB' },
            { id: '2', name: 'United States of America', code: 'US' },
          ],
        },
      };

    case 'nextOrderStates':
      return { data: { nextOrderStates: ['ArrangingPayment', 'Cancelled'] } };

    case 'transitionOrderToState': {
      const s = ensureOrder();
      s.order.state = variables?.state ?? s.order.state;
      return { data: { transitionOrderToState: serializeOrder(s.order) } };
    }

    case 'addPaymentToOrder': {
      const s = ensureOrder();
      if (!s.order.lines.length) {
        return { data: { addPaymentToOrder: errorResult('ORDER_PAYMENT_STATE_ERROR', 'No items') } };
      }
      s.order.state = 'PaymentSettled';
      s.order.active = false;
      s.order.payments = [{ id: '1', state: 'Settled', method: 'standard-payment', amount: 1000, metadata: {} }];
      const placed = serializeOrder(s.order);
      s.order = undefined; // Vendure clears the active order once it is placed
      return { data: { addPaymentToOrder: placed } };
    }

    case 'createStripePaymentIntent':
      return { data: { createStripePaymentIntent: 'mock_pi_secret' } };

    case 'generateBraintreeClientToken':
      return { data: { generateBraintreeClientToken: 'mock_braintree_token' } };

    case 'login': {
      if (variables?.email !== CUSTOMER.emailAddress || variables?.password !== CUSTOMER_PASSWORD) {
        return { data: { login: errorResult('INVALID_CREDENTIALS_ERROR', 'The provided credentials are invalid') } };
      }
      const s = ensureSession();
      s.authenticated = true;
      setAuthToken(s.token);
      return {
        data: {
          login: {
            __typename: 'CurrentUser',
            id: CUSTOMER.id,
            identifier: CUSTOMER.emailAddress,
            channels: [{ id: '1', token: 'mock-channel', permissions: ['Authenticated'] }],
          },
        },
      };
    }

    case 'logout': {
      if (session) {
        session.authenticated = false;
        session.order = undefined;
      }
      return { data: { logout: { __typename: 'Success', success: true } } };
    }

    case 'registerCustomerAccount':
      return { data: { registerCustomerAccount: { __typename: 'Success', success: true } } };

    case 'verifyCustomerAccount': {
      const s = ensureSession();
      s.authenticated = true;
      setAuthToken(s.token);
      return {
        data: {
          verifyCustomerAccount: {
            __typename: 'CurrentUser', id: CUSTOMER.id, identifier: CUSTOMER.emailAddress,
            channels: [{ id: '1', token: 'mock-channel', permissions: ['Authenticated'] }],
          },
        },
      };
    }

    case 'updateCustomer':
      return { data: { updateCustomer: { ...CUSTOMER, ...(variables?.input ?? {}) } } };

    case 'updateCustomerPassword':
      return { data: { updateCustomerPassword: { __typename: 'Success', success: true } } };

    case 'requestUpdateCustomerEmailAddress':
      return { data: { requestUpdateCustomerEmailAddress: { __typename: 'Success', success: true } } };

    case 'updateCustomerEmailAddress':
      return { data: { updateCustomerEmailAddress: { __typename: 'Success', success: true } } };

    case 'createCustomerAddress':
    case 'updateCustomerAddress':
    case 'deleteCustomerAddress':
      return { data: { [operationName]: { __typename: 'Success', success: true, id: '1' } } };

    default:
      return { errors: [{ message: `Mock Vendure API: unhandled operation "${operationName}"` }] };
  }
}

/** Pull the operation name out of a GraphQL document string. */
function parseOperationName(query) {
  const match = /(?:query|mutation)\s+([A-Za-z0-9_]+)/.exec(query ?? '');
  return match ? match[1] : undefined;
}

export function startMockVendureApi() {
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      let payload;
      try {
        payload = JSON.parse(body || '{}');
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ errors: [{ message: 'Invalid JSON' }] }));
      }
      const operationName = payload.operationName ?? parseOperationName(payload.query);
      const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
      const session = getSession(bearer);

      let issuedToken;
      const result = execute(operationName, payload.variables, session, (t) => (issuedToken = t));

      const headers = { 'Content-Type': 'application/json' };
      if (issuedToken) headers['vendure-auth-token'] = issuedToken;
      res.writeHead(200, headers);
      res.end(JSON.stringify(result));
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}/shop-api`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}
