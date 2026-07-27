/**
 * Mock payment gateway.
 *
 * This module replaces the hosted third-party card gateway with a self-hosted
 * mock that can run anywhere (e.g. ECS/Lambda) without external credentials.
 * It mirrors the shape of the objects a hosted card gateway would return
 * (payment intents with a client secret, confirmations with a `succeeded`
 * status) so the checkout flow is unchanged from the storefront's point of view.
 */

export interface MockPaymentIntent {
  id: string;
  object: 'payment_intent';
  clientSecret: string;
  amount: number;
  currency: string;
  status: 'requires_payment_method';
  created: number;
  metadata: Record<string, string>;
}

export interface MockPaymentConfirmation {
  id: string;
  object: 'payment_intent';
  amount: number;
  currency: string;
  status: 'succeeded';
  created: number;
  paymentMethod: {
    id: string;
    type: 'card';
    card: {
      brand: string;
      last4: string;
      expMonth: number;
      expYear: number;
    };
  };
}

function randomId(prefix: string) {
  const random = Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now().toString(36)}${random}`;
}

/**
 * Creates a payment intent for the given amount. The returned `clientSecret`
 * is passed to the payment form and later sent back as the payment metadata
 * when the order is settled by the Vendure server.
 */
export async function createMockPaymentIntent(options: {
  amount: number;
  currencyCode: string;
  orderCode?: string;
}): Promise<MockPaymentIntent> {
  const id = randomId('pi');
  return {
    id,
    object: 'payment_intent',
    clientSecret: `${id}_secret_${randomId('sk').slice(3)}`,
    amount: options.amount,
    currency: options.currencyCode.toLowerCase(),
    status: 'requires_payment_method',
    created: Math.floor(Date.now() / 1000),
    metadata: options.orderCode ? { orderCode: options.orderCode } : {},
  };
}

/**
 * Confirms a payment intent. The mock gateway always succeeds.
 */
export async function confirmMockPayment(options: {
  clientSecret: string;
  amount: number;
  currencyCode: string;
}): Promise<MockPaymentConfirmation> {
  const [id] = options.clientSecret.split('_secret_');
  return {
    id,
    object: 'payment_intent',
    amount: options.amount,
    currency: options.currencyCode.toLowerCase(),
    status: 'succeeded',
    created: Math.floor(Date.now() / 1000),
    paymentMethod: {
      id: randomId('pm'),
      type: 'card',
      card: {
        brand: 'visa',
        last4: '4242',
        expMonth: 12,
        expYear: new Date().getFullYear() + 2,
      },
    },
  };
}
