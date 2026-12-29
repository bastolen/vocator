/**
 * @file An ESLint rule of our own: a function with more logic says in a comment what it does.
 *
 * Counts the paths through a function, as ESLint's `complexity` does: one, and one more for each
 * `if`, loop, `case`, `catch`, `? :`, `&&`, `||` and `??`. Functions inside it count for themselves.
 */

/** From this number of paths on, a function needs a comment. */
const LIMIT = 10;

const BRANCHES = [
  'IfStatement',
  'ConditionalExpression',
  'LogicalExpression',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
  'CatchClause',
  'SwitchCase[test]',
].join(', ');

/**
 * The name of a function, and the statement or member that its comment stands above. Nothing for a
 * function without a name.
 */
function findPlace(node) {
  const { parent } = node;
  let host = node;
  let name = node.id?.name;
  if (['VariableDeclarator', 'Property', 'MethodDefinition'].includes(parent.type)) {
    name ??= (parent.id ?? parent.key).name;
    host = parent.type === 'VariableDeclarator' ? parent.parent : parent;
  }
  if (/^(Export|Return)/.test(host.parent.type)) {
    host = host.parent;
  }
  return name && { name, host };
}

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      missing: '`{{name}}` has {{paths}} paths through it. Say in a comment what it does.',
    },
  },
  create(context) {
    const counts = [];
    return {
      ':function': () => counts.push(1),
      [BRANCHES]: () => {
        if (counts.length) {
          counts[counts.length - 1] += 1;
        }
      },
      ':function:exit': (node) => {
        const paths = counts.pop();
        const place = paths >= LIMIT && findPlace(node);
        if (!place) {
          return;
        }
        const above = context.sourceCode.getCommentsBefore(place.host).at(-1);
        if (above?.type !== 'Block' || !above.value.startsWith('*')) {
          const { name } = place;
          context.report({ node: place.host, messageId: 'missing', data: { name, paths } });
        }
      },
    };
  },
};

export default { rules: { 'comment-logic': rule } };
