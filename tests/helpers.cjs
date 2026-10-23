const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const modules = new Map();
function loadTs(relativePath) {
  const filename = path.resolve(relativePath);
  if (modules.has(filename)) return modules.get(filename).exports;
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const originalRequire = mod.require.bind(mod);
  mod.require = (specifier) => {
    if (specifier.startsWith('@/')) return loadTs(`${specifier.slice(2)}.ts`);
    if (specifier.startsWith('.')) return loadTs(path.resolve(path.dirname(filename), `${specifier}.ts`));
    return originalRequire(specifier);
  };
  modules.set(filename, mod);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, filename);
  return mod.exports;
}

module.exports = { loadTs };
