const simulator = document.getElementById('simulator');
const native = browser.runtime.connectNative('sidereal');
function attachFilePicker() {
  simulator.contentWindow.SiderealFiles = {
    exportSession(value) { native.postMessage({ action: 'exportFile', value }); },
    importSession() { native.postMessage({ action: 'importFile' }); }
  };
}
simulator.addEventListener('load', attachFilePicker);
attachFilePicker();

native.onMessage.addListener(({ action, kind, value }) => {
  const app = simulator.contentWindow;
  if (action === 'back') {
    native.postMessage({ action: 'backResult', handled: app.siderealBack?.() === true });
  } else if (action === 'document') {
    app.dispatchEvent(new app.CustomEvent('sidereal-file', { detail: {kind, value} }));
  } else if (action === 'suspend' || action === 'resume') {
    app.dispatchEvent(new app.Event('sidereal-' + action));
  }
});
