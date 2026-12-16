const browserProxyPanel = (() => {
  const byId = id => document.getElementById('proxy' + id);
  const toolField = byId('ToolField'), custom = byId('Custom'), scheme = byId('Scheme');
  const group = byId('Group');
  const yakitPorts = byId('YakitPorts');
  const groups = {
    intercept: { burp: 'Burp', yakit: 'Yakit' },
    client: { clash: 'Clash', shadowrocket: 'Shadowrocket' },
    custom: { custom: '自定义' }
  };
  const lastTool = {};
  const library = byId('Library'), savedSelect = byId('Saved'), profileName = byId('Name');
  let savedProfiles = [], temporaryDraft;
  function renderLibrary(id = '') {
    savedSelect.replaceChildren(new Option('临时配置', ''), ...savedProfiles.map(item => new Option(item.name, item.id)));
    savedSelect.value = id;
    profileName.value = savedProfiles.find(item => item.id === id)?.name || '';
    byId('Count').textContent = '已保存 ' + savedProfiles.length + ' / 5';
    byId('Save').textContent = id ? '保存修改' : '保存方案';
    byId('Delete').hidden = !id;
  }
  let selectedTool, selectedGroup;
  function selectTool(name) {
    selectedTool = name;
    selectedGroup = Object.keys(groups).find(key => Object.hasOwn(groups[key], name));
    lastTool[selectedGroup] = name;
    for (const button of group.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.value === selectedGroup));
    }
    toolField.hidden = selectedGroup === 'custom';
    library.hidden = selectedGroup !== 'custom';
    byId('PassLabel').textContent = selectedGroup === 'custom' ? '密码（保存方案时加密保存）' : '密码（启用期间记住）';
    for (const button of toolField.querySelectorAll('button')) {
      button.hidden = !Object.hasOwn(groups[selectedGroup], button.value);
      button.setAttribute('aria-pressed', String(button.value === name));
    }
  }
  const host = byId('Host'), port = byId('Port'), message = byId('Message');
  const apply = byId('Apply'), clear = byId('Clear');
  const authChoice = byId('AuthChoice'), user = byId('User'), pass = byId('Pass');
  function resetAuth() {
    authChoice.value = 'browser';
    user.value = pass.value = '';
  }
  const settings = chrome.proxy?.settings;
  const toolButton = byId('Switch');
  let indicatorRead = 0;
  async function refreshIndicator() {
    const request = ++indicatorRead;
    let server;
    try {
      const state = await settings?.get({ incognito: false });
      if (state?.levelOfControl === 'controlled_by_this_extension' && state.value?.mode === 'fixed_servers') {
        server = state.value.rules?.singleProxy;
      }
    } catch { /* An unavailable setting cannot confirm an active proxy. */ }
    if (request !== indicatorRead) return;
    toolButton.toggleAttribute('data-proxy-active', Boolean(server));
    toolButton.title = server ? `本插件代理已启用 · ${server.scheme.toUpperCase()} · ${server.host}:${server.port}` : '配置浏览器代理';
    toolButton.setAttribute('aria-label', server ? '浏览器代理，已启用' : '浏览器代理');
  }
  const scope = 'regular_only';
  let busy = false;
  let level = '';
  const profiles = {
    burp: { scheme: 'http', host: '127.0.0.1', port: 8080 },
    yakit: { scheme: 'http', host: '127.0.0.1', port: 8085 },
    clash: { scheme: 'http', host: '127.0.0.1', port: 7890 },
    shadowrocket: { scheme: 'http', host: '127.0.0.1', port: 1082 },
    custom: { scheme: 'http', host: '', port: '' }
  };
  function showProfile() {
    const profile = profiles[selectedTool];
    host.value = profile.host;
    port.value = profile.port;
    scheme.value = profile.scheme;
    controls();
  }

  function controls() {
    const http = ['http', 'https'].includes(scheme.value);
    const credentials = http && authChoice.value === 'password';
    byId('AuthMode').hidden = !http;
    byId('AuthHint').hidden = http;
    authChoice.disabled = busy || !http;
    for (const input of [user, pass]) {
      input.parentElement.hidden = !credentials;
      input.required = credentials;
      input.disabled = busy || !credentials;
    }
    yakitPorts.hidden = selectedTool !== 'yakit';
    for (const button of yakitPorts.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.value === port.value));
    }
    custom.disabled = busy;
    scheme.disabled = ['burp', 'yakit'].includes(selectedTool);
    toolField.disabled = busy;
    group.disabled = busy;
    library.disabled = busy;
    apply.disabled = busy || !['controlled_by_this_extension', 'controllable_by_this_extension'].includes(level);
    clear.disabled = busy || level !== 'controlled_by_this_extension';
  }

  async function read(populate) {
    let lastPreset;
    if (populate) {
      resetAuth();
      savedProfiles = await proxyCredentials.listProfiles();
      renderLibrary();
      temporaryDraft = null;
      const saved = await chrome.storage.local.get(['proxyLastPreset', ...Object.keys(profiles).map(name => 'proxyProfile_' + name)]);
      for (const name of Object.keys(profiles)) {
        if (saved['proxyProfile_' + name]) profiles[name] = saved['proxyProfile_' + name];
      }
      lastPreset = saved.proxyLastPreset;
      if (Object.hasOwn(profiles, lastPreset)) selectTool(lastPreset);
      showProfile();
    }
    if (!settings) throw new Error('当前无法使用代理接口。请在扩展管理页重新加载 V2.3.12，并确认浏览器已授予代理权限。');
    const state = await settings.get({ incognito: false });
    level = state.levelOfControl;
    const server = state.value?.rules?.singleProxy;
    let status = '使用浏览器原设置';
    if (level === 'controlled_by_this_extension' && server) {
      status = server.scheme.toUpperCase() + ' · ' + server.host + ':' + server.port;
      if (populate) {
        const matches = name => profiles[name]?.host === server.host && profiles[name].scheme === server.scheme && Number(profiles[name].port) === server.port;
        selectTool([lastPreset, ...Object.keys(profiles)].find(name => Object.hasOwn(profiles, name) && matches(name)) || 'custom');
        profiles[selectedTool] = server;
      }
    } else if (level === 'controlled_by_other_extensions') status = '其他扩展正在管理代理';
    else if (level === 'not_controllable') status = '浏览器策略限制修改';
    byId('State').textContent = status;
    byId('State').dataset.tone = level === 'controlled_by_this_extension' ? 'active' :
      ['controlled_by_other_extensions', 'not_controllable'].includes(level) ? 'warning' : 'neutral';
    if (populate && level === 'controlled_by_this_extension' && server) {
      showProfile();
      const auth = await proxyCredentials.read();
      if (auth && auth.host === server.host && auth.port === server.port && auth.scheme === server.scheme) {
        authChoice.value = 'password';
        user.value = auth.username;
        pass.value = auth.password;
      }
    }
  }

  function selectedServer() {
    const raw = host.value.trim();
    const address = raw.includes(':') && !raw.startsWith('[') ? '[' + raw + ']' : raw;
    if (!raw || /[\s/@?#%\\]/.test(raw)) throw new Error('请输入主机名或 IP 地址，端口请单独填写');
    let hostname;
    try {
      const parsed = new URL('http://' + address);
      if (address.startsWith('[') && !address.endsWith(']')) throw new Error();
      hostname = parsed.hostname;
    } catch { throw new Error('代理主机格式有误'); }
    const number = Number(port.value);
    if (!Number.isInteger(number) || number < 1 || number > 65535) throw new Error('端口范围为 1–65535');
    return { scheme: scheme.value, host: hostname, port: number };
  }

  function formDraft() {
    return { server: { host: host.value, port: port.value, scheme: scheme.value },
      auth: authChoice.value === 'password' ? { username: user.value, password: pass.value } : null };
  }
  function loadDraft(draft) {
    profiles.custom = { ...draft.server };
    resetAuth();
    if (draft.auth) {
      authChoice.value = 'password';
      user.value = draft.auth.username;
      pass.value = draft.auth.password;
    }
    showProfile();
  }
  async function manageProfile(action) {
    if (busy) return;
    const id = savedSelect.value;
    const item = savedProfiles.find(entry => entry.id === id);
    if (action === 'delete' && (!item || !window.confirm('删除方案「' + item.name + '」？'))) return;
    busy = true;
    controls();
    message.textContent = '';
    try {
      if (action === 'select') {
        if (item && !temporaryDraft) temporaryDraft = formDraft();
        const draft = item ? { server: item.server, auth: item.auth && await proxyCredentials.decrypt(item.auth) } : temporaryDraft;
        if (draft) loadDraft(draft);
        if (!item) temporaryDraft = null;
        renderLibrary(id);
      } else if (action === 'delete') {
        savedProfiles = await proxyCredentials.editProfiles(id, null);
        renderLibrary();
        loadDraft(temporaryDraft || { server: { scheme: 'http', host: '', port: '' } });
        temporaryDraft = null;
        message.textContent = '方案已删除。';
      } else {
        const name = profileName.value.trim();
        if (!id && savedProfiles.length >= 5) throw new Error('已保存 5 个方案，请先删除一个。');
        if (!name) { profileName.focus(); throw new Error('请输入方案名称。'); }
        const server = selectedServer();
        const draft = formDraft();
        if (draft.auth && (!draft.auth.username || !draft.auth.password)) throw new Error('请填写代理账号和密码。');
        const auth = draft.auth && await proxyCredentials.encrypt(draft.auth);
        savedProfiles = await proxyCredentials.editProfiles(id, { name, server, auth });
        if (!id) temporaryDraft = draft;
        renderLibrary(id || savedProfiles[savedProfiles.length - 1].id);
        message.textContent = '方案已保存。';
      }
    } catch (error) {
      message.textContent = error.message || String(error);
    } finally { busy = false; controls(); }
  }
  savedSelect.addEventListener('change', () => manageProfile('select'));
  byId('Save').addEventListener('click', () => manageProfile('save'));
  byId('Delete').addEventListener('click', () => manageProfile('delete'));
  profileName.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); manageProfile('save'); }
  });

  async function run(action) {
    if (busy) return;
    busy = true;
    message.textContent = '';
    controls();
    try {
      await read(action === 'open');
      if (action === 'apply') {
        if (!['controlled_by_this_extension', 'controllable_by_this_extension'].includes(level)) throw new Error('当前代理设置受其他配置控制');
        const server = selectedServer();
        const auth = ['http','https'].includes(server.scheme) && authChoice.value === 'password'
          ? { ...server, username: user.value, password: pass.value } : null;
        if (auth && (!auth.username || !auth.password)) throw new Error('请填写代理账号和密码');
        const previous = await proxyCredentials.read();
        await proxyCredentials.write(auth);
        try {
          await settings.set({ scope, value: { mode: 'fixed_servers', rules: { singleProxy: server } } });
        } catch (error) {
          await proxyCredentials.write(previous);
          throw error;
        }
        profiles[selectedTool] = server;
        await chrome.storage.local.set({ ['proxyProfile_' + selectedTool]: server, proxyLastPreset: selectedTool });
      } else if (action === 'clear' && level === 'controlled_by_this_extension') {
        const previous = await proxyCredentials.read();
        await proxyCredentials.write(null);
        try {
          await settings.clear({ scope });
        } catch (error) {
          await proxyCredentials.write(previous);
          throw error;
        }
        resetAuth();
      }
      if (action !== 'open') await read(false);
    } catch (error) {
      message.textContent = error.message || String(error);
      if (action === 'open') {
        level = '';
        byId('State').textContent = '代理不可用';
        byId('State').dataset.tone = 'warning';
      }
    } finally { busy = false; controls(); }
  }

  yakitPorts.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || busy || selectedTool !== 'yakit' || port.value === button.value) return;
    port.value = button.value;
    port.dispatchEvent(new Event('input', { bubbles: true }));
  });
  custom.addEventListener('input', () => {
    resetAuth();
    controls();
    profiles[selectedTool] = { scheme: scheme.value, host: host.value, port: port.value };
  });
  authChoice.addEventListener('change', () => {
    if (authChoice.value === 'browser') resetAuth();
    controls();
  });
  function chooseTool(name) {
    if (name === selectedTool) return;
    if (selectedTool === 'custom' && savedSelect.value) {
      if (temporaryDraft) profiles.custom = temporaryDraft.server;
      temporaryDraft = null;
      renderLibrary();
    }
    selectTool(name);
    resetAuth();
    showProfile();
  }
  group.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button) chooseTool(lastTool[button.value] || Object.keys(groups[button.value])[0]);
  });
  toolField.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button) chooseTool(button.value);
  });
  byId('Form').addEventListener('submit', e => { e.preventDefault(); run('apply'); });
  clear.addEventListener('click', () => run('clear'));
  settings?.onChange.addListener(() => {
    refreshIndicator();
    if (!byId('Panel').hidden && !busy) run('refresh');
  });
  selectTool('burp');
  showProfile();
  refreshIndicator();
  return { open: () => run('open') };
})();
