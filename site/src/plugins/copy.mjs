// A listing that shows a change contains the old lines too, marked in red. The copy button leaves them out,
// and so does selecting the listing by hand, so that what the reader pastes is the new code.
import { definePlugin } from '@astrojs/starlight/expressive-code';
import { selectAll } from '@astrojs/starlight/expressive-code/hast';

const removed = (line) => line.getAnnotations().some((a) => a.markerType === 'del' && !a.inlineRange);

export const copyNewLines = () => definePlugin({
	name: 'copy-new-lines',
	baseStyles: `.ec-line.del { user-select: none; }`,
	hooks: {
		postprocessRenderedBlock: ({ codeBlock, renderData }) => {
			const lines = codeBlock.getLines();
			if (!lines.some(removed)) return;
			for (const button of selectAll('button[data-code]', renderData.blockAst))
				button.properties.dataCode = lines.filter((l) => !removed(l)).map((l) => l.text).join('\x7f');
		},
	},
});
