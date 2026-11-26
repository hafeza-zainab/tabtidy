let hideTimer

export function showToast(message, kind = 'info', action) {
  const root = document.querySelector('#toast-root')
  if (!root) return
  root.innerHTML = `<div class="toast toast-${kind}" role="status"><span class="toast-message"></span>${action ? '<button class="toast-action" type="button"></button>' : ''}</div>`
  root.querySelector('.toast-message').textContent = message
  if (action) {
    const button = root.querySelector('.toast-action')
    button.textContent = action.label
    button.addEventListener('click', () => {
      action.onClick?.()
      root.innerHTML = ''
    }, { once: true })
  }
  window.clearTimeout(hideTimer)
  hideTimer = window.setTimeout(() => { root.innerHTML = '' }, 3600)
}
