export function showToast(container, msg) {
  if (!container) return;
  const node = document.createElement('div');
  node.className = 'toast';
  node.textContent = msg;
  container.appendChild(node);
  setTimeout(() => node.remove(), 3500);
}

export function showAlert(alertEl, message, type = 'error') {
  if (!alertEl) return;
  if (!message) {
    alertEl.classList.add('hidden');
    alertEl.textContent = '';
    return;
  }
  alertEl.textContent = message;
  alertEl.className = `alert ${type === 'info' ? 'info' : ''}`;
}
