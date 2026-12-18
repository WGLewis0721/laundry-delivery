const sandboxRoot = 'https://connect.squareupsandbox.com/v2/payments';

export function createSquareSandbox({ accessToken, locationId, fetcher = fetch }) {
  async function post(path = '', payload = {}) {
    const response = await fetcher(sandboxRoot + path, {
      method: 'POST', body: JSON.stringify(payload), redirect: 'error',
      headers: {
        Authorization: 'Bearer ' + accessToken,
        'Content-Type': 'application/json',
        'Square-Version': '2026-11-18',
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error('Square Sandbox request failed');
    return (await response.json()).payment;
  }

  return {
    async authorize(key, token, cents) {
      const payment = await post('', {
        idempotency_key: key, source_id: token, location_id: locationId,
        amount_money: { amount: cents, currency: 'USD' }, autocomplete: false,
        delay_action: 'CANCEL', delay_duration: 'PT5M',
      });
      if (payment?.status !== 'APPROVED' || !/^[A-Za-z0-9_-]+$/.test(payment.id ?? '') ||
          payment.amount_money?.amount !== cents || payment.amount_money?.currency !== 'USD') {
        throw new Error('Square Sandbox did not authorize the expected amount');
      }
      return payment.id;
    },
    async capture(id, cents) {
      const payment = await post('/' + id + '/complete');
      if (payment?.status !== 'COMPLETED' || payment.id !== id ||
          payment.amount_money?.amount !== cents || payment.amount_money?.currency !== 'USD') {
        throw new Error('Square Sandbox capture was not verified');
      }
    },
    async void(id) {
      const payment = await post('/' + id + '/cancel');
      if (payment?.status !== 'CANCELED') throw new Error('Square Sandbox hold was not canceled');
    },
  };
}
