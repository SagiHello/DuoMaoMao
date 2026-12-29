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
  // A conversation can overlay the score sheet. Back must dismiss the
  // conversation first, without triggering the sheet's room exit action.
  const chatting = document.querySelector('#chatPanel:not([hidden])')
  if (!chatting && !dialog.hidden && dialog.querySelector('.outcome')) {
    dialog.querySelector('[data-action="leave"]').click()
    return true
  }
  if (!chatting && dialog.hidden && !home.hidden) return false
  document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', code:'Escape', bubbles:true}))
  return true
}
