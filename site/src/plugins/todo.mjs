// Makes the TODO comments of a starter file stand out, because they are where the learner works.
// A TODO is a comment that starts with the word, together with the comment lines right below it.
import { ExpressiveCodeAnnotation, definePlugin } from '@astrojs/starlight/expressive-code';
import { h } from '@astrojs/starlight/expressive-code/hast';

const COMMENT = /^\s*(\/\/|#(?!\w))/;
const TODO = /^\s*(?:\/\/|#)\s*(TODO(?: \d+)?:?)/;

// Every line of the TODOs, with the match on their first lines and null on the others.
function todoLines(codeBlock) {
	const found = new Map();
	// A solution names its file in the title. Its TODOs are done.
	if (/\btitle=/.test(codeBlock.meta)) return found;
	let inside = false;
	for (const [i, { text }] of codeBlock.getLines().entries()) {
		const start = text.match(TODO);
		inside = Boolean(start) || (inside && COMMENT.test(text));
		if (inside) found.set(i, start);
	}
	return found;
}

class Label extends ExpressiveCodeAnnotation {
	render({ nodesToTransform }) {
		return nodesToTransform.map((node) => h('strong', { class: 'todo-label' }, node));
	}
}

export const todo = () => definePlugin({
	name: 'todo',
	// !important: the theme colors every inner span through a stronger selector
	baseStyles: `
		.ec-line.todo { box-shadow: inset 5px 0 var(--red); }
		.ec-line.todo .code span { color: var(--sl-color-accent) !important; font-style: normal !important; }
		.ec-line.todo .todo-label { font-weight: 700; }
	`,
	hooks: {
		annotateCode: ({ codeBlock }) => {
			for (const [i, start] of todoLines(codeBlock)) {
				if (!start) continue;
				const columnStart = start[0].length - start[1].length;
				codeBlock.getLine(i).addAnnotation(new Label({ inlineRange: { columnStart, columnEnd: start[0].length } }));
			}
		},
		postprocessRenderedLine: ({ codeBlock, lineIndex, renderData }) => {
			if (!todoLines(codeBlock).has(lineIndex)) return;
			const props = renderData.lineAst.properties;
			props.className = [].concat(props.className ?? [], 'todo');
		},
	},
});
