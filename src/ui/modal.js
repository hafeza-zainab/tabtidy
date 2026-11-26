export function createModal() {
  const root = document.createElement('dialog')
  root.className = 'modal'
  root.setAttribute('aria-labelledby', 'modal-title')
  document.body.append(root)

  root.addEventListener('click', (event) => {
    if (event.target === root) root.close()
  })

  return {
    open({ title, body, actionLabel = 'Close' }) {
      root.innerHTML = `
        <div class="modal-card">
          <button class="icon-button modal-close" type="button" aria-label="Close dialog">×</button>
          <p class="eyebrow">A little note</p>
          <h2 id="modal-title">${title}</h2>
          <p class="modal-copy">${body}</p>
          <button class="button button-primary modal-action" type="button">${actionLabel}</button>
        </div>
      `
      root.querySelectorAll('.modal-close, .modal-action').forEach((button) => {
        button.addEventListener('click', () => root.close())
      })
      root.showModal()
    },
    close() { root.close() },
  }
}
