import { denyTool } from './policy.js';
const validName = name => typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(name);
const fault = (code, message) => Object.assign(new Error(message), { code });

/** Parent approvals bind to the exact in-memory ToolDefinition object, never just a name. */
export function createToolApproval({ getDefinitions }) {
  let active = new Map();
  let activeRevision = null;
  function definitions() {
    let list;
    try { list = getDefinitions(); } catch {
      throw fault('TOOL_CATALOG_UNAVAILABLE', 'The Host tool catalog is not ready');
    }
    if (!Array.isArray(list)) throw fault('TOOL_CATALOG_UNAVAILABLE', 'The Host tool catalog is not ready');
    const byName = new Map();
    for (const definition of list) {
      if (!definition || !validName(definition.name)) continue;
      if (byName.has(definition.name)) throw fault('TOOL_CATALOG_AMBIGUOUS', 'The Host exposes an ambiguous tool name');
      byName.set(definition.name, definition);
    }
    return byName;
  }
  function listTools() {
    const byName = definitions();
    return { available: true, tools: [...byName.values()].map(definition => ({
      name: definition.name,
      description: typeof definition.description === 'string' ? definition.description.slice(0, 240) : '',
    })).sort((a, b) => a.name.localeCompare(b.name)) };
  }
  function prepare(names, revision) {
    if (!Number.isSafeInteger(revision) || revision < 0) throw fault('INVALID_POLICY', 'Invalid approval revision');
    if (!Array.isArray(names) || names.length > 50 || names.some(name => name === 'run_code' || !validName(name)) ||
        new Set(names).size !== names.length) throw fault('INVALID_POLICY', 'Invalid tool approval list');
    if (names.length === 0) return () => { active = new Map(); activeRevision = revision; };
    const byName = definitions();
    const next = new Map();
    for (const name of names) {
      const definition = byName.get(name);
      if (!definition || definition.name !== name ||
          typeof definition.description !== 'string' || !definition.description.trim()) {
        throw fault('TOOL_CATALOG_CHANGED', 'A selected tool is no longer available or has no description');
      }
      next.set(name, definition);
    }
    return () => { active = next; activeRevision = revision; };
  }
  function guard(execution, allowedNames, revision) {
    const definition = execution?.definition;
    if (activeRevision === revision && execution?.name !== 'run_code' && typeof execution?.name === 'string' && Array.isArray(allowedNames) &&
        allowedNames.includes(execution.name) && definition?.name === execution.name &&
        active.get(execution.name) === definition) return undefined;
    return denyTool();
  }
  return {
    listTools, prepare, guard,
    invalidate() { active = new Map(); activeRevision = null; },
    activeNames(revision) { return activeRevision === revision ? [...active.keys()].sort() : []; },
  };
}
