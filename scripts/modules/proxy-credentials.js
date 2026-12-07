// Shared by the extension popup and service worker, on the extension origin.
const proxyCredentials = (() => {
  async function record(mode, operation) {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open('aegis-proxy-auth', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('credentials');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('credentials', mode);
        const request = operation(tx.objectStore('credentials'));
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error || new Error('代理凭据存储失败'));
      });
    } finally { db.close(); }
  }
  async function read() {
    const saved = await record('readonly', store => store.get('active'));
    if (!saved) return (await chrome.storage.session.get('proxySessionAuth')).proxySessionAuth;
    return decrypt(saved);
  }
  async function decrypt(saved) {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: saved.iv }, saved.key, saved.data);
    return JSON.parse(new TextDecoder().decode(plain));
  }
  async function write(auth) {
    await chrome.storage.session.remove('proxySessionAuth');
    if (!auth) return record('readwrite', store => store.delete('active'));
    const saved = await encrypt(auth);
    await record('readwrite', store => store.put(saved, 'active'));
  }
  async function encrypt(auth) {
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(auth)));
    return { key, iv, data };
  }
  const listProfiles = async () => (await record('readonly', store => store.get('profiles'))) || [];
  async function editProfiles(id, replacement) {
    return navigator.locks.request('aegis-proxy-profiles', async () => {
      const items = await listProfiles();
      const index = items.findIndex(item => item.id === id);
      if (id && index < 0) throw new Error('此方案已删除，请重新打开面板。');
      if (!replacement) items.splice(index, 1);
      else {
        if (!id && items.length >= 5) throw new Error('已保存 5 个方案，请先删除一个。');
        if (items.some(item => item.id !== id && item.name === replacement.name)) throw new Error('已有同名方案，请换一个名称。');
        const item = { ...replacement, id: id || crypto.randomUUID() };
        if (id) items[index] = item;
        else items.push(item);
      }
      await record('readwrite', store => store.put(items, 'profiles'));
      return items;
    });
  }
  return { read, write, encrypt, decrypt, listProfiles, editProfiles };
})();
