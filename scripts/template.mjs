const TAG = /\{\{\s*([#/]?)(if|unless|each|else)?\s*([^}]*?)\s*\}\}/g;
const LINE_HOLDING_ONLY_A_BLOCK_TAG = /^[ \t]*\{\{\s*(?:[#/](?:if|unless|each)|else)\b[^}]*\}\}[ \t]*\r?\n/gm;

export function render(template, context, itemOutsideAnyEach = undefined) {
  const tree = parse(takeBlockTagLinesWithTheirTags(template));
  return renderNodes(tree, { root: context, item: itemOutsideAnyEach });
}

function takeBlockTagLinesWithTheirTags(template) {
  return template.replace(LINE_HOLDING_ONLY_A_BLOCK_TAG, (line) => line.trim());
}

function parse(template) {
  const root = newBlock("root", "");
  const stack = [root];
  let last = 0;
  for (const match of template.matchAll(TAG)) {
    const [whole, sign, keyword, arg] = match;
    const open = stack.at(-1);
    open.current.push({ text: template.slice(last, match.index) });
    last = match.index + whole.length;
    if (sign === "#") {
      const block = newBlock(keyword, arg);
      open.current.push(block);
      stack.push(block);
    } else if (sign === "/") {
      if (open.kind !== keyword) throw new Error(`Unexpected {{/${keyword}}} at offset ${match.index}`);
      stack.pop();
    } else if (keyword === "else") {
      if (open.kind === "root") throw new Error(`{{else}} outside a block at offset ${match.index}`);
      open.current = open.otherwise;
    } else {
      open.current.push({ value: arg });
    }
  }
  stack.at(-1).current.push({ text: template.slice(last) });
  if (stack.length > 1) throw new Error(`Unclosed {{#${stack.at(-1).kind} ${stack.at(-1).path}}}`);
  return root.then;
}

function newBlock(kind, path) {
  const block = { kind, path, then: [], otherwise: [] };
  block.current = block.then;
  return block;
}

function renderNodes(nodes, scope) {
  return nodes.map((node) => renderNode(node, scope)).join("");
}

function renderNode(node, scope) {
  if ("text" in node) return node.text;
  if ("value" in node) return stringify(lookup(node.value, scope, { required: true }), node.value);
  const value = lookup(node.path, scope, { required: false });
  if (node.kind === "if") return renderNodes(isTruthy(value) ? node.then : node.otherwise, scope);
  if (node.kind === "unless") return renderNodes(isTruthy(value) ? node.otherwise : node.then, scope);
  if (node.kind === "each") return renderEach(value, node, scope);
  throw new Error(`Unknown block ${node.kind}`);
}

function renderEach(list, node, scope) {
  if (list === undefined) return "";
  if (!Array.isArray(list)) throw new Error(`{{#each ${node.path}}} needs an array`);
  return list.map((item) => renderNodes(node.then, { root: scope.root, item })).join("");
}

function lookup(path, scope, { required }) {
  const fromItem = path.startsWith(".");
  const parts = (fromItem ? path.slice(1) : path).split(".").filter(Boolean);
  let value = fromItem ? scope.item : scope.root;
  for (const part of parts) value = value?.[part];
  if (value === undefined && required) throw new Error(`No value for {{${path}}}`);
  return value;
}

function isTruthy(value) {
  if (Array.isArray(value)) return value.length > 0;
  if (value && typeof value === "object" && "enabled" in value) return Boolean(value.enabled);
  return Boolean(value);
}

function stringify(value, path) {
  if (value !== null && typeof value === "object") throw new Error(`{{${path}}} is an object; name a field`);
  return String(value);
}
