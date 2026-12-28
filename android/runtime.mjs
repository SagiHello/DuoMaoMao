// The Android build runs under the same project URL as the shared invitations.
// Older WebViews on Android 8–10 may not yet have these two helpers.
if (!Array.prototype.at) {
  Object.defineProperty(Array.prototype, 'at', {
    configurable:true, writable:true,
    value(index) {
      const i = Math.trunc(index) || 0
      return this[i < 0 ? this.length + i : i]
    }
  })
}
if (!String.prototype.replaceAll) {
  Object.defineProperty(String.prototype, 'replaceAll', {
    configurable:true, writable:true,
    value(pattern, replacement) {
      return this.split(pattern).join(replacement)
    }
  })
}

// Keep this callback one-way. The page has no access to a Java object.
window.duoBack = () => {
  const dialog = document.getElementById('dialog')
  const home = document.getElementById('home')
  if (!dialog.hidden) {
    if (dialog.querySelector('.outcome')) {
      dialog.querySelector('[data-action="leave"]').click()
      return true
    }
  } else if (!home.hidden) {
    return false
  }
  document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', code:'Escape', bubbles:true}))
  return true
}
