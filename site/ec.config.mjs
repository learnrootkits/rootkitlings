import { defineEcConfig } from '@astrojs/starlight/expressive-code';
import { copyNewLines } from './src/plugins/copy.mjs';
import { terminal } from './src/plugins/terminal.mjs';
import { todo } from './src/plugins/todo.mjs';

const ink = 'var(--sl-color-white)', paper = 'var(--sl-color-black)', line = 'var(--line)', panel = 'var(--panel)';

export default defineEcConfig({
	// Text blocks are file trees and aligned columns, which wrapping would break: they scroll instead.
	defaultProps: { wrap: true, overridesByLang: { text: { wrap: false } } },
	// The provided files name themselves in the panel summary, so do not let a first-line
	// comment (like an SPDX license tag) be mistaken for a file name and removed from the code.
	frames: { extractFileNameFromCode: false },
	plugins: [terminal(), todo(), copyNewLines()],
	styleOverrides: {
		borderColor: line,
		borderWidth: '1px',
		borderRadius: '0',
		codeBackground: paper,
		focusBorder: 'var(--sl-color-accent)',
		frames: {
			frameBoxShadowCssValue: 'none',
			editorTabBarBackground: panel,
			editorTabBarBorderBottomColor: line,
			editorActiveTabBackground: panel,
			editorActiveTabForeground: ink,
			editorActiveTabIndicatorTopColor: 'transparent',
			terminalBackground: paper,
			terminalTitlebarBackground: panel,
			terminalTitlebarForeground: ink,
			terminalTitlebarBorderBottomColor: line,
			inlineButtonBorderOpacity: '1',
			tooltipSuccessBackground: ink,
			tooltipSuccessForeground: paper,
		},
		// See-through, so the code stays easier to see than the marker, in light and dark.
		textMarkers: {
			insBackground: 'rgb(46 160 67 / 0.1)',
			insBorderColor: 'rgb(46 160 67 / 0.5)',
			insDiffIndicatorColor: 'rgb(46 160 67 / 0.9)',
			delBackground: 'rgb(218 54 51 / 0.09)',
			delBorderColor: 'rgb(218 54 51 / 0.45)',
			delDiffIndicatorColor: 'rgb(218 54 51 / 0.9)',
			lineMarkerAccentWidth: '2px',
		},
	},
});
