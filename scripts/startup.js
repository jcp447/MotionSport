(() => {
  const { rescueWorker, build } = document.currentScript.dataset;
  const container = navigator.serviceWorker;
  const root = document.getElementById('root');
  let recovering = false;
  const recoveryKey = 'motionsport:recovery:' + build;
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.style.cssText = 'padding:1rem 1.25rem;font:1rem system-ui;color:#172a22';
  const showStatus = text => {
    status.textContent = text;
    if (!status.isConnected) root.before(status);
  };
  const retry = () => {
    showStatus('No se pudo cargar MotionSport.');
    const button = document.createElement('button');
    button.textContent = 'Reintentar';
    button.onclick = () => { sessionStorage.removeItem(recoveryKey); location.reload(); };
    status.append(' ', button);
  };

  if (container && !container.controller?.scriptURL.endsWith('/' + rescueWorker))
    void container.register(new URL('sw.js', document.baseURI)).catch(() => {});

  function recover(failedLoad) {
    if (recovering) return;
    recovering = true;
    showStatus('Recuperando los archivos de MotionSport…');
    if (!container || sessionStorage.getItem(recoveryKey)) { retry(); return; }
    let active = true;
    let interval;
    const timeout = setTimeout(() => { stop(); retry(); }, 42000);
    function stop() {
      active = false;
      clearInterval(interval);
      clearTimeout(timeout);
    }
    const check = () => {
      if (!active) return;
      if (!failedLoad && root.firstElementChild) {
        stop();
        status.remove();
        return;
      }
      const current = container.controller;
      if (current && new URL(current.scriptURL).pathname.endsWith('/' + rescueWorker)) {
        stop();
        sessionStorage.setItem(recoveryKey, '1');
        location.reload();
      }
    };
    interval = setInterval(check, 200);
    void container.register(new URL(rescueWorker, document.baseURI)).then(registration => {
      const apply = () => {
        if (registration.waiting && new URL(registration.waiting.scriptURL).pathname.endsWith('/' + rescueWorker))
          registration.waiting.postMessage({ type: 'activate-update' });
        check();
      };
      registration.addEventListener('updatefound', () => registration.installing?.addEventListener('statechange', apply));
      registration.installing?.addEventListener('statechange', apply);
      apply();
    }).catch(() => { stop(); retry(); });
  }
  window.addEventListener('vite:preloadError', () => recover(true));
  const module = document.querySelector('script[type="module"][src]');
  module?.addEventListener('error', () => recover(true));
  setTimeout(() => {
    if (!root.firstElementChild) recover(false);
    else if (!recovering) sessionStorage.removeItem(recoveryKey);
  }, 4000);
})();
