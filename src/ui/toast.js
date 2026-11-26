let hideTimer

export function showToast(message, kind = 'info') {
  const root = document.querySelector('#toast-root')
  if (!root) return
  root.innerHTML = `<div class="toast toast-${kind}" role="status">${message}</div>`
  window.clearTimeout(hideTimer)
  hideTimer = window.setTimeout(() => { root.innerHTML = '' }, 3600)
}
