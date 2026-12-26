// Shows every [data-whatsapp] link once /contact-config.js has a number; otherwise they stay hidden.
// Elements marked [data-contact-fallback] are the primary call to action only while WhatsApp is off.
const digits = String(window.WONDER_CONTACT?.whatsappNumber || '').replace(/\D/g, '');
if (/^\d{8,15}$/.test(digits)) {
  for (const link of document.querySelectorAll('[data-whatsapp]')) {
    link.href = `https://wa.me/${digits}`;
    link.hidden = false;
  }
  for (const link of document.querySelectorAll('[data-contact-fallback]')) link.classList.remove('primary');
  document.documentElement.classList.add('has-whatsapp');
}
