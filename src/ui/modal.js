export function createModal() {
  const root = document.createElement('dialog')
  root.className = 'modal'
  root.setAttribute('aria-labelledby', 'modal-title')
  document.body.append(root)

  root.addEventListener('click', (event) => {
    if (event.target === root) root.close()
  })

  let pendingPreviewDecision
  root.addEventListener('close', () => {
    pendingPreviewDecision?.(false)
    pendingPreviewDecision = null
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
    confirmCloudPreview({ text, reasons = [] }) {
      if (root.open) root.close()
      root.innerHTML = `
        <div class="modal-card preview-modal">
          <button class="icon-button modal-close" type="button" aria-label="Cancel cloud request">×</button>
          <p class="eyebrow">PRIVACY PREVIEW</p>
          <h2 id="modal-title">What leaves your device</h2>
          <p class="modal-copy">This request will go to the Gemini Developer API. Review the redacted prompt, then choose whether to send it.</p>
          ${reasons.length ? '<p class="preview-reasons"></p>' : ''}
          <pre class="cloud-preview"></pre>
          <div class="preview-actions">
            <button class="button button-secondary preview-cancel" type="button" data-tour="preview-cancel">Cancel</button>
            <button class="button button-primary preview-send" type="button">Send to cloud</button>
          </div>
        </div>
      `
      const safePreview = String(text).replace(/[&<>"']/g, (character) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
      }[character]))
      root.querySelector('.cloud-preview').innerHTML = safePreview.replace(/(Customer [A-Z]+|Private detail \d+)/g, '<mark>$1</mark>')
      const reasonsNode = root.querySelector('.preview-reasons')
      if (reasonsNode) reasonsNode.textContent = `Cloud is being offered because: ${reasons.map((reason) => String(reason)).join(' ')}`
      return new Promise((resolve) => {
        pendingPreviewDecision = resolve
        root.querySelectorAll('.modal-close, .preview-cancel').forEach((button) => {
          button.addEventListener('click', () => root.close())
        })
        root.querySelector('.preview-send').addEventListener('click', () => {
          pendingPreviewDecision?.(true)
          pendingPreviewDecision = null
          root.close()
        })
        root.showModal()
      })
    },
    close() { root.close() },
  }
}
