// Chrome handles the challenge handshake. Only supply credentials to our
// configured proxy, once per request, never to an origin server.
(() => {
  const attempted = new Set();
  const forget = ({ requestId }) => attempted.delete(requestId);
  const filter = { urls: ['<all_urls>'] };
  async function restoreEnabledProxy() {
    if ((await chrome.storage.session.get('proxyStartupChecked')).proxyStartupChecked) return;
    const auth = await proxyCredentials.read();
    if (auth) {
      const state = await chrome.proxy.settings.get({ incognito: false });
      if (state.levelOfControl === 'controllable_by_this_extension') {
        const { scheme, host, port } = auth;
        await chrome.proxy.settings.set({ scope: 'regular_only', value: { mode: 'fixed_servers', rules: { singleProxy: { scheme, host, port } } } });
      }
    }
    await chrome.storage.session.set({proxyStartupChecked:true});
  }
  const startupReady = restoreEnabledProxy().catch(() => {});
  chrome.runtime.onStartup.addListener(() => startupReady);
  async function answer(details) {
    if (!details.isProxy || details.incognito || attempted.has(details.requestId) ||
        !['basic', 'digest'].includes(details.scheme?.toLowerCase())) return {};
    await startupReady;
    const [state, auth] = await Promise.all([
      chrome.proxy.settings.get({ incognito: false }), proxyCredentials.read()
    ]);
    const server = state.value?.rules?.singleProxy;
    if (!auth || state.levelOfControl !== 'controlled_by_this_extension' || state.value.mode !== 'fixed_servers' ||
        !server || !['http', 'https'].includes(server.scheme) || server.scheme !== auth.scheme ||
        server.host !== auth.host || server.port !== auth.port ||
        details.challenger?.host.toLowerCase() !== auth.host.toLowerCase() || details.challenger.port !== auth.port) return {};
    attempted.add(details.requestId);
    return { authCredentials: { username: auth.username, password: auth.password } };
  }
  chrome.webRequest.onAuthRequired.addListener((details, callback) => {
    answer(details).then(callback, () => callback({}));
  }, filter, ['asyncBlocking']);
  chrome.webRequest.onCompleted.addListener(forget, filter);
  chrome.webRequest.onErrorOccurred.addListener(forget, filter);
})();
