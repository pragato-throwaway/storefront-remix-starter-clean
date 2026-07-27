import { CreditCardIcon, XCircleIcon } from '@heroicons/react/24/solid';
import { useState } from 'react';
import { Form } from '@remix-run/react';
import { useTranslation } from 'react-i18next';

/**
 * A self-hosted card payment form which replaces the hosted third-party card
 * element. The card details are never sent anywhere: the form posts the payment
 * intent's client secret to this route's action, which settles the order
 * against the Vendure server via the mock payment gateway.
 */
export function CardPaymentForm({
  clientSecret,
  paymentMethodCode,
  paymentError,
}: {
  clientSecret: string;
  paymentMethodCode: string;
  paymentError?: string;
}) {
  const { t } = useTranslation();
  const [cardNumber, setCardNumber] = useState('4242 4242 4242 4242');
  const [expiry, setExpiry] = useState('12 / 30');
  const [cvc, setCvc] = useState('123');

  const inputClasses =
    'block w-full rounded-md border-gray-300 shadow-sm focus:border-primary-500 focus:ring-primary-500 sm:text-sm';

  return (
    <Form method="post" className="w-full max-w-md">
      <input type="hidden" name="paymentMethodCode" value={paymentMethodCode} />
      <input type="hidden" name="paymentNonce" value={clientSecret} />

      {paymentError && (
        <div className="rounded-md bg-red-50 p-4 mb-8">
          <div className="flex">
            <div className="flex-shrink-0">
              <XCircleIcon
                className="h-5 w-5 text-red-400"
                aria-hidden="true"
              />
            </div>
            <div className="ml-3">
              <h3 className="text-sm font-medium text-red-800">
                {t('checkout.paymentErrorMessage')}
              </h3>
              <div className="mt-2 text-sm text-red-700">{paymentError}</div>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-4">
        <div>
          <label
            htmlFor="cardNumber"
            className="block text-sm font-medium text-gray-700"
          >
            {t('checkout.cardNumber')}
          </label>
          <input
            id="cardNumber"
            name="cardNumber"
            autoComplete="cc-number"
            inputMode="numeric"
            required
            value={cardNumber}
            onChange={(e) => setCardNumber(e.target.value)}
            className={inputClasses}
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="cardExpiry"
              className="block text-sm font-medium text-gray-700"
            >
              {t('checkout.cardExpiry')}
            </label>
            <input
              id="cardExpiry"
              name="cardExpiry"
              autoComplete="cc-exp"
              required
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
              className={inputClasses}
            />
          </div>
          <div>
            <label
              htmlFor="cardCvc"
              className="block text-sm font-medium text-gray-700"
            >
              {t('checkout.cardCvc')}
            </label>
            <input
              id="cardCvc"
              name="cardCvc"
              autoComplete="cc-csc"
              inputMode="numeric"
              required
              value={cvc}
              onChange={(e) => setCvc(e.target.value)}
              className={inputClasses}
            />
          </div>
        </div>
      </div>

      <button
        type="submit"
        className="flex w-full px-6 bg-primary-600 hover:bg-primary-700 items-center justify-center space-x-2 py-3 my-4 border border-transparent text-base font-medium rounded-md shadow-sm text-white focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary-500"
      >
        <CreditCardIcon className="w-5 h-5"></CreditCardIcon>
        <span>{t('checkout.payWith')} card</span>
      </button>
    </Form>
  );
}
