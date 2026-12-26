const form = document.querySelector('#inquiry-form');
const stamp = current => {
  const field = current?.querySelector('[name="formStarted"]');
  if (field) field.value = String(Date.now());
};
if (form) stamp(form);
form?.addEventListener('submit', async event => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  const button = form.querySelector('button[type="submit"]');
  const status = document.querySelector('#inquiry-status');
  button.disabled = true;
  status.textContent = '正在发送… Sending your inquiry…';
  try {
    const payload = Object.fromEntries(new FormData(form));
    const response = await fetch('/api/inquiry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(40000) });
    const data = await response.json();
    if (!response.ok) throw new Error(`提交没有成功，请检查后重试，或直接发邮件给我们。${data.error ? ` ${data.error}` : ' Please check the form or email the studio.'}`);
    status.textContent = data.confirmationSent === false ? `询价 ${data.id} 已收到，但确认邮件没有发出，请保存这个编号。Inquiry ${data.id} received, but your confirmation email could not be sent — please keep this reference.` : `询价 ${data.id} 已收到，请查看邮箱（包括垃圾邮件）。我们会通过邮件回复你。Inquiry ${data.id} received — please check your inbox (and spam folder). We will reply by email.`;
    form.reset();
    stamp(form);
  } catch (error) {
    status.textContent = error.name === 'TimeoutError' || error.name === 'TypeError' ? '暂时无法确认是否发送成功。重新提交前，请先查看邮箱，或发邮件到 wonder07090518@gmail.com。We could not confirm delivery — please check your inbox or email wonder07090518@gmail.com before resubmitting.' : error.message;
  } finally { button.disabled = false; }
});
