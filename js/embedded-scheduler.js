const appointments = Object.freeze({ small: 71507331, medium: 71534170, large: 71534185 });

export function pickupEmbedUrl(plan) {
  if (typeof plan !== 'string' || !Object.hasOwn(appointments, plan)) return null;
  const url = new URL('https://app.acuityscheduling.com/schedule.php');
  url.search = new URLSearchParams({ owner: '34111632', ref: 'embedded_csp', appointmentType: appointments[plan] });
  return url.href;
}

export function createEmbeddedScheduler(doc) {
  const container = doc.getElementById('pickup-embed');
  const message = doc.getElementById('pickup-message');
  let timer;

  function clear() {
    clearTimeout(timer);
    container.replaceChildren();
    message.textContent = '';
  }

  function open(plan) {
    clear();
    const url = pickupEmbedUrl(plan);
    if (!url) {
      message.textContent = 'Online scheduling is currently unavailable for this option.';
      return;
    }
    const frame = doc.createElement('iframe');
    frame.title = 'Soapbox Caddie pickup scheduler';
    frame.allow = 'payment';
    frame.src = url;
    message.textContent = 'Loading pickup times…';
    const settle = text => {
      if (!container.contains(frame)) return;
      clearTimeout(timer);
      message.textContent = text;
    };
    const unavailable = 'If pickup times do not appear, go back and select your bag again.';
    frame.addEventListener('load', () => settle(''), { once: true });
    frame.addEventListener('error', () => settle(unavailable), { once: true });
    timer = setTimeout(() => settle(unavailable), 12000);
    container.append(frame);
  }

  return { clear, open, resume: clear };
}
