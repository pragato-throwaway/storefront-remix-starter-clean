/**
 * An in-memory mock of the Vendure Shop API (GraphQL) used when the test suite
 * runs in "local" mode (i.e. no APP_URL is set).
 *
 * The Remix storefront talks to Vendure over HTTP via `graphqlWrapper.ts`, so
 * the cleanest way to boot the real app with mocked dependencies is to stand up
 * a tiny GraphQL-over-HTTP server that speaks just enough of the Vendure Shop
 * API for the storefront's loaders/actions to work.
 *
 * Auth/session handling mirrors Vendure's bearer-token strategy: when a request
 * arrives without an `Authorization: Bearer` header we mint a new session token
 * and return it in the `vendure-auth-token` response header, which the
 * storefront then persists in its own cookie session.
 */
import * as http from 'http';
import { AddressInfo } from 'net';

const ASSET_PREVIEW = 'https://example.com/assets/preview.jpg';

interface MockVariant {
  id: string;
  name: string;
  priceWithTax: number;
  price: number;
  sku: string;
  stockLevel: string;
}

interface MockProduct {
  id: string;
  name: string;
  slug: string;
  description: string;
  collectionIds: string[];
  variants: MockVariant[];
}

interface MockCollection {
  id: string;
  name: string;
  slug: string;
  parentName: string;
}

const COLLECTIONS: MockCollection[] = [
  {
    id: '2',
    name: 'Electronics',
    slug: 'electronics',
    parentName: '__root_collection__',
  },
  { id: '3', name: 'Computers', slug: 'computers', parentName: 'Electronics' },
  {
    id: '6',
    name: 'Furniture',
    slug: 'furniture',
    parentName: '__root_collection__',
  },
];

const PRODUCTS: MockProduct[] = [
  {
    id: '1',
    name: 'Laptop',
    slug: 'laptop',
    description: 'Now equipped with seventh-generation Intel Core processors.',
    collectionIds: ['2', '3'],
    variants: [
      {
        id: '1',
        name: 'Laptop 13 inch 8GB',
        priceWithTax: 155880,
        price: 129900,
        sku: 'L2201308',
        stockLevel: 'IN_STOCK',
      },
      {
        id: '2',
        name: 'Laptop 15 inch 8GB',
        priceWithTax: 175080,
        price: 145900,
        sku: 'L2201508',
        stockLevel: 'IN_STOCK',
      },
    ],
  },
  {
    id: '2',
    name: 'Tablet',
    slug: 'tablet',
    description: 'A thin and light tablet with a beautiful display.',
    collectionIds: ['2'],
    variants: [
      {
        id: '3',
        name: 'Tablet',
        priceWithTax: 79200,
        price: 66000,
        sku: 'TB100',
        stockLevel: 'IN_STOCK',
      },
    ],
  },
  {
    id: '3',
    name: 'Bonsai Tree',
    slug: 'bonsai-tree',
    description: 'A hand-crafted bonsai tree for your desk.',
    collectionIds: ['6'],
    variants: [
      {
        id: '4',
        name: 'Bonsai Tree',
        priceWithTax: 22839,
        price: 19032,
        sku: 'B01MXFLUSV',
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
  phoneNumber: '5555555',
  emailAddress: 'test@vendure.io',
};

const VALID_CREDENTIALS = {
  username: 'test@vendure.io',
  password: 'test',
};

interface OrderLine {
  id: string;
  quantity: number;
  variantId: string;
}

interface Session {
  token: string;
  authenticated: boolean;
  order?: {
    id: string;
    code: string;
    state: string;
    lines: OrderLine[];
    shippingAddress?: Record<string, any>;
    shippingMethodId?: string;
    customer?: Record<string, any>;
    active: boolean;
  };
}

function asset(id: string) {
  return { id, preview: ASSET_PREVIEW };
}

function findProductByVariantId(variantId: string) {
  for (const product of PRODUCTS) {
    const variant = product.variants.find((v) => v.id === variantId);
    if (variant) return { product, variant };
  }
  return undefined;
}

export class MockVendureApi {
  private server?: http.Server;
  private sessions = new Map<string, Session>();
  private nextId = 1;
  /** Emails registered through registerCustomerAccount */
  private registered = new Set<string>();

  async listen(): Promise<string> {
    this.server = http.createServer((req, res) => this.handle(req, res));
    await new Promise<void>((resolve) =>
      this.server!.listen(0, '127.0.0.1', resolve),
    );
    const { port } = this.server!.address() as AddressInfo;
    return `http://127.0.0.1:${port}/shop-api`;
  }

  async close(): Promise<void> {
    if (!this.server) return;
    await new Promise<void>((resolve, reject) =>
      this.server!.close((err) => (err ? reject(err) : resolve())),
    );
    this.server = undefined;
  }

  private handle(req: http.IncomingMessage, res: http.ServerResponse) {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let body: any = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      } catch {
        /* ignore */
      }
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };

      // Vendure bearer-token session handling
      const auth = req.headers['authorization'];
      let token =
        typeof auth === 'string' ? auth.replace(/^Bearer\s+/i, '') : '';
      let session = token ? this.sessions.get(token) : undefined;
      if (!session) {
        token = `mock-token-${this.nextId++}-${Date.now()}`;
        session = { token, authenticated: false };
        this.sessions.set(token, session);
        headers['vendure-auth-token'] = token;
      }

      const payload = this.resolve(body, session);
      res.writeHead(200, headers);
      res.end(JSON.stringify(payload));
    });
  }

  private resolve(body: any, session: Session) {
    const query: string = body?.query ?? '';
    const variables: any = body?.variables ?? {};
    const match = /\b(query|mutation)\s+(\w+)/.exec(query);
    const operation = match?.[2] ?? '';

    switch (operation) {
      case 'collections':
        return this.data({
          collections: {
            items: COLLECTIONS.map((c) => ({
              id: c.id,
              name: c.name,
              slug: c.slug,
              parent: { name: c.parentName },
              featuredAsset: asset(c.id),
            })),
          },
        });

      case 'collection': {
        const collection = COLLECTIONS.find(
          (c) => c.slug === variables.slug || c.id === variables.id,
        );
        if (!collection) return this.data({ collection: null });
        return this.data({
          collection: {
            id: collection.id,
            name: collection.name,
            slug: collection.slug,
            breadcrumbs: [
              {
                id: '1',
                name: '__root_collection__',
                slug: '__root_collection__',
              },
              {
                id: collection.id,
                name: collection.name,
                slug: collection.slug,
              },
            ],
            children: COLLECTIONS.filter(
              (c) => c.parentName === collection.name,
            ).map((c) => ({
              id: c.id,
              name: c.name,
              slug: c.slug,
              featuredAsset: asset(c.id),
            })),
          },
        });
      }

      case 'product': {
        const product = PRODUCTS.find(
          (p) => p.slug === variables.slug || p.id === variables.id,
        );
        if (!product) return this.data({ product: null });
        return this.data({ product: this.detailedProduct(product) });
      }

      case 'search':
      case 'searchFacetValues': {
        const input = variables.input ?? {};
        let items = PRODUCTS;
        if (input.collectionSlug) {
          const collection = COLLECTIONS.find(
            (c) => c.slug === input.collectionSlug,
          );
          items = collection
            ? items.filter((p) => p.collectionIds.includes(collection.id))
            : [];
        }
        if (input.term) {
          const term = String(input.term).toLowerCase();
          items = items.filter(
            (p) =>
              p.name.toLowerCase().includes(term) ||
              p.slug.toLowerCase().includes(term),
          );
        }
        const totalItems = items.length;
        const skip = input.skip ?? 0;
        const take = input.take ?? 25;
        const paged = items.slice(skip, skip + take);
        return this.data({
          search: {
            totalItems,
            items: paged.map((p) => ({
              productId: p.id,
              productName: p.name,
              slug: p.slug,
              productAsset: asset(p.id),
              currencyCode: 'USD',
              priceWithTax: {
                __typename: 'PriceRange',
                min: Math.min(...p.variants.map((v) => v.priceWithTax)),
                max: Math.max(...p.variants.map((v) => v.priceWithTax)),
              },
            })),
            facetValues: [
              {
                count: totalItems,
                facetValue: {
                  id: '1',
                  name: 'Electronics',
                  facet: { id: '1', name: 'category' },
                },
              },
            ],
          },
        });
      }

      case 'activeChannel':
        return this.data({
          activeChannel: { id: '1', currencyCode: 'USD' },
        });

      case 'activeCustomer':
        return this.data({
          activeCustomer: session.authenticated
            ? {
                id: CUSTOMER.id,
                firstName: CUSTOMER.firstName,
                lastName: CUSTOMER.lastName,
              }
            : null,
        });

      case 'activeCustomerDetails':
        return this.data({
          activeCustomer: session.authenticated ? { ...CUSTOMER } : null,
        });

      case 'activeCustomerAddresses':
        return this.data({
          activeCustomer: session.authenticated
            ? { id: CUSTOMER.id, addresses: [] }
            : null,
        });

      case 'activeCustomerOrderList':
        return this.data({
          activeCustomer: session.authenticated
            ? { orders: { totalItems: 0, items: [] } }
            : null,
        });

      case 'activeOrder':
        return this.data({ activeOrder: this.order(session) });

      case 'orderByCode': {
        const found = [...this.sessions.values()].find(
          (s) => s.order?.code === variables.code,
        );
        if (!found) {
          return {
            errors: [
              {
                message: `No Order with the code "${variables.code}" could be found`,
                extensions: { code: 'FORBIDDEN' },
              },
            ],
          };
        }
        return this.data({ orderByCode: this.order(found) });
      }

      case 'availableCountries':
        return this.data({
          availableCountries: [
            { id: '1', name: 'United States of America', code: 'US' },
            { id: '2', name: 'United Kingdom', code: 'GB' },
          ],
        });

      case 'eligibleShippingMethods':
        return this.data({
          eligibleShippingMethods: [
            {
              id: '1',
              name: 'Standard Shipping',
              description: '',
              metadata: null,
              price: 500,
              priceWithTax: 500,
            },
            {
              id: '2',
              name: 'Express Shipping',
              description: '',
              metadata: null,
              price: 1000,
              priceWithTax: 1000,
            },
          ],
        });

      case 'eligiblePaymentMethods':
        return this.data({
          eligiblePaymentMethods: [
            {
              id: '1',
              code: 'standard-payment',
              name: 'Standard Payment',
              description: '',
              eligibilityMessage: null,
              isEligible: true,
            },
          ],
        });

      case 'nextOrderStates':
        return this.data({
          nextOrderStates: ['ArrangingPayment', 'Cancelled'],
        });

      case 'addItemToOrder': {
        const hit = findProductByVariantId(String(variables.productVariantId));
        if (!hit) {
          return this.data({
            addItemToOrder: {
              __typename: 'OrderModificationError',
              errorCode: 'ORDER_MODIFICATION_ERROR',
              message: 'No ProductVariant with that id exists',
            },
          });
        }
        const order = this.ensureOrder(session);
        const existing = order.lines.find(
          (l) => l.variantId === hit.variant.id,
        );
        if (existing) {
          existing.quantity += Number(variables.quantity ?? 1);
        } else {
          order.lines.push({
            id: String(this.nextId++),
            variantId: hit.variant.id,
            quantity: Number(variables.quantity ?? 1),
          });
        }
        return this.data({ addItemToOrder: this.order(session) });
      }

      case 'adjustOrderLine': {
        const order = session.order;
        const line = order?.lines.find(
          (l) => l.id === String(variables.orderLineId),
        );
        if (!line) {
          return this.data({
            adjustOrderLine: {
              __typename: 'OrderModificationError',
              errorCode: 'ORDER_MODIFICATION_ERROR',
              message: 'This order line does not exist',
            },
          });
        }
        line.quantity = Number(variables.quantity);
        if (line.quantity <= 0) {
          order!.lines = order!.lines.filter((l) => l.id !== line.id);
        }
        return this.data({ adjustOrderLine: this.order(session) });
      }

      case 'removeOrderLine': {
        const order = session.order;
        if (!order) {
          return this.data({
            removeOrderLine: {
              __typename: 'OrderModificationError',
              errorCode: 'ORDER_MODIFICATION_ERROR',
              message: 'No active order',
            },
          });
        }
        order.lines = order.lines.filter(
          (l) => l.id !== String(variables.orderLineId),
        );
        return this.data({ removeOrderLine: this.order(session) });
      }

      case 'setCustomerForOrder': {
        const order = this.ensureOrder(session);
        order.customer = {
          id: '99',
          firstName: variables.input?.firstName ?? '',
          lastName: variables.input?.lastName ?? '',
          emailAddress: variables.input?.emailAddress ?? '',
        };
        return this.data({ setCustomerForOrder: this.order(session) });
      }

      case 'setOrderShippingAddress': {
        const order = this.ensureOrder(session);
        order.shippingAddress = { ...(variables.input ?? {}) };
        return this.data({ setOrderShippingAddress: this.order(session) });
      }

      case 'setOrderShippingMethod': {
        const order = this.ensureOrder(session);
        order.shippingMethodId = String(variables.shippingMethodId);
        return this.data({ setOrderShippingMethod: this.order(session) });
      }

      case 'transitionOrderToState': {
        if (!session.order) {
          return this.data({
            transitionOrderToState: {
              __typename: 'OrderStateTransitionError',
              errorCode: 'ORDER_STATE_TRANSITION_ERROR',
              message: 'No active order',
            },
          });
        }
        session.order.state = String(variables.state);
        return this.data({ transitionOrderToState: this.order(session) });
      }

      case 'addPaymentToOrder': {
        if (!session.order) {
          return this.data({
            addPaymentToOrder: {
              __typename: 'NoActiveOrderError',
              errorCode: 'NO_ACTIVE_ORDER_ERROR',
              message: 'There is no active order',
            },
          });
        }
        session.order.state = 'PaymentSettled';
        session.order.active = false;
        return this.data({ addPaymentToOrder: this.order(session) });
      }

      case 'login': {
        const identifier = variables.email ?? variables.username;
        const ok =
          identifier === VALID_CREDENTIALS.username &&
          variables.password === VALID_CREDENTIALS.password;
        if (!ok) {
          return this.data({
            login: {
              __typename: 'InvalidCredentialsError',
              errorCode: 'INVALID_CREDENTIALS_ERROR',
              message: 'The provided credentials are invalid',
            },
          });
        }
        session.authenticated = true;
        return this.data({
          login: {
            __typename: 'CurrentUser',
            id: CUSTOMER.id,
            identifier: CUSTOMER.emailAddress,
          },
        });
      }

      case 'logout':
        session.authenticated = false;
        return this.data({ logout: { success: true } });

      case 'registerCustomerAccount': {
        const email = variables.input?.emailAddress;
        if (!email) {
          return this.data({
            registerCustomerAccount: {
              __typename: 'MissingPasswordError',
              errorCode: 'MISSING_PASSWORD_ERROR',
              message: 'A password must be provided',
            },
          });
        }
        this.registered.add(email);
        return this.data({
          registerCustomerAccount: { __typename: 'Success', success: true },
        });
      }

      case 'verifyCustomerAccount':
        return this.data({
          verifyCustomerAccount: {
            __typename: 'VerificationTokenInvalidError',
            errorCode: 'VERIFICATION_TOKEN_INVALID_ERROR',
            message: 'Verification token not recognized',
          },
        });

      case 'updateCustomer':
        return this.data({ updateCustomer: { __typename: 'Customer' } });

      case 'updateCustomerPassword':
        return this.data({
          updateCustomerPassword: {
            __typename: 'Success',
            success: true,
          },
        });

      case 'requestUpdateCustomerEmailAddress':
        return this.data({
          requestUpdateCustomerEmailAddress: { __typename: 'Success' },
        });

      case 'updateCustomerEmailAddress':
        return this.data({
          updateCustomerEmailAddress: { __typename: 'Success' },
        });

      case 'createCustomerAddress':
        return this.data({ createCustomerAddress: { __typename: 'Address' } });

      case 'updateCustomerAddress':
        return this.data({ updateCustomerAddress: { __typename: 'Address' } });

      case 'deleteCustomerAddress':
        return this.data({ deleteCustomerAddress: { success: true } });

      case 'generateBraintreeClientToken':
        return this.data({ generateBraintreeClientToken: null });

      case 'createStripePaymentIntent':
        return this.data({ createStripePaymentIntent: null });

      default:
        return {
          errors: [
            { message: `Mock Vendure API: unhandled operation "${operation}"` },
          ],
        };
    }
  }

  private data(data: any) {
    return { data };
  }

  private detailedProduct(product: MockProduct) {
    return {
      id: product.id,
      name: product.name,
      description: product.description,
      collections: product.collectionIds.map((id) => {
        const collection = COLLECTIONS.find((c) => c.id === id)!;
        return {
          id: collection.id,
          slug: collection.slug,
          name: collection.name,
          breadcrumbs: [
            {
              id: '1',
              name: '__root_collection__',
              slug: '__root_collection__',
            },
            { id: collection.id, name: collection.name, slug: collection.slug },
          ],
        };
      }),
      facetValues: [
        {
          facet: { id: '1', code: 'brand', name: 'brand' },
          id: '1',
          code: 'mock-brand',
          name: 'Mock Brand',
        },
      ],
      featuredAsset: asset(product.id),
      assets: [asset(product.id)],
      variants: product.variants.map((v) => ({
        id: v.id,
        name: v.name,
        priceWithTax: v.priceWithTax,
        currencyCode: 'USD',
        sku: v.sku,
        stockLevel: v.stockLevel,
        featuredAsset: asset(product.id),
      })),
    };
  }

  private ensureOrder(session: Session) {
    if (!session.order) {
      session.order = {
        id: String(this.nextId++),
        code: `MOCK${Date.now()}${this.nextId++}`,
        state: 'AddingItems',
        lines: [],
        active: true,
      };
    }
    return session.order;
  }

  private order(session: Session) {
    const order = session.order;
    if (!order) return null;
    const lines = order.lines.map((line) => {
      const hit = findProductByVariantId(line.variantId)!;
      return {
        id: line.id,
        unitPriceWithTax: hit.variant.priceWithTax,
        linePriceWithTax: hit.variant.priceWithTax * line.quantity,
        quantity: line.quantity,
        featuredAsset: asset(hit.product.id),
        productVariant: {
          id: hit.variant.id,
          name: hit.variant.name,
          price: hit.variant.price,
          product: { id: hit.product.id, slug: hit.product.slug },
        },
      };
    });
    const subTotalWithTax = lines.reduce((t, l) => t + l.linePriceWithTax, 0);
    const shippingWithTax = order.shippingMethodId ? 500 : 0;
    return {
      __typename: 'Order',
      id: order.id,
      code: order.code,
      active: order.active,
      createdAt: new Date().toISOString(),
      state: order.state,
      currencyCode: 'USD',
      totalQuantity: lines.reduce((t, l) => t + l.quantity, 0),
      subTotal: Math.round(subTotalWithTax / 1.2),
      subTotalWithTax,
      taxSummary: [
        {
          description: 'Standard Tax',
          taxRate: 20,
          taxTotal: Math.round(subTotalWithTax - subTotalWithTax / 1.2),
        },
      ],
      shippingWithTax,
      totalWithTax: subTotalWithTax + shippingWithTax,
      customer: order.customer ?? null,
      shippingAddress: order.shippingAddress
        ? {
            fullName: order.shippingAddress.fullName ?? null,
            streetLine1: order.shippingAddress.streetLine1 ?? null,
            streetLine2: order.shippingAddress.streetLine2 ?? null,
            company: order.shippingAddress.company ?? null,
            city: order.shippingAddress.city ?? null,
            province: order.shippingAddress.province ?? null,
            postalCode: order.shippingAddress.postalCode ?? null,
            countryCode: order.shippingAddress.countryCode ?? null,
            phoneNumber: order.shippingAddress.phoneNumber ?? null,
          }
        : null,
      shippingLines: order.shippingMethodId
        ? [
            {
              shippingMethod: {
                id: order.shippingMethodId,
                name: 'Standard Shipping',
              },
              priceWithTax: 500,
            },
          ]
        : [],
      lines,
      payments: [],
    };
  }
}
