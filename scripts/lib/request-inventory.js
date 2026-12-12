// Static source inventory. Keep literal paths as written: a client may set its own base URL.
globalThis.readRequestInventory = function (source, parser) {
  if (!/\b(?:fetch|axios)\b/.test(source)) return { entries: [], status: 'no-match' };
  if (source.length > 1024 * 1024) return { entries: [], status: 'size-limit' };
  let root;
  try {
    root = parser.parse(source, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  } catch {
    try { root = parser.parse(source, { ecmaVersion: 'latest', sourceType: 'script', locations: true }); }
    catch { return { entries: [], status: 'parse-error' }; }
  }
  const entries = [];
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    if (node.type === 'CallExpression') {
      const fn = node.callee;
      let call;
      if (fn.type === 'Identifier' && fn.name === 'fetch') call = 'fetch';
      if (fn.type === 'MemberExpression' && !fn.computed && fn.object.type === 'Identifier') {
        const owner = fn.object.name, method = fn.property.name;
        if (['window', 'globalThis'].includes(owner) && method === 'fetch') call = owner + '.fetch';
        if (owner === 'axios' && ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'].includes(method)) call = 'axios.' + method;
      }
      const arg = node.arguments[0];
      if (call && arg) {
        const path = arg.type === 'Literal' ? arg.value : arg.type === 'TemplateLiteral' && !arg.expressions.length ? arg.quasis[0].value.cooked : null;
        if (typeof path === 'string' && path.trim() && !/^(?:data|blob|javascript):/i.test(path)) {
          entries.push({ call, path, line: node.loc.start.line, column: node.loc.start.column + 1 });
        }
      }
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) {
        for (const item of child) if (item?.type) stack.push(item);
      } else if (child?.type) stack.push(child);
    }
  }
  return { entries, status: 'parsed' };
};
