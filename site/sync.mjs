// Turns each exercise README into one page, in the route's order. The READMEs stay the only
// source: this writes generated files under src/content/docs/, which git ignores. Run before build.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bySlug, phases } from './course.mjs';
import { asPairs, asTable, asTree, diagrams, fileId, keyOf } from './diagrams.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'src/content/docs');

// A `<pid>` in prose would be read as an HTML tag and vanish. Escape a bare `<` back to text,
// but never inside a fenced block or an inline code span, where the reader copies it as written.
function keepAngles(md) {
	let fenced = false;
	return md
		.split('\n')
		.map((line) => {
			if (/^\s*```/.test(line)) fenced = !fenced;
			if (fenced || /^\s*```/.test(line)) return line;
			return line
				.split(/(`[^`]*`)/)
				.map((part) => (part.startsWith('`') ? part : part.replace(/</g, '&lt;')))
				.join('');
		})
		.join('\n');
}

// Puts the drawing of an ASCII diagram in its place, and turns text tables, file trees, and the
// list of TODOs into real ones. Whatever is left, such as terminal output, stays as it is.
const drawn = new Set();
function drawBlocks(md, files) {
	return md.replace(/^```text\n([\s\S]*?)^```$/gm, (fence, block) => {
		const key = keyOf(block);
		if (diagrams[key]) drawn.add(key);
		return diagrams[key] ?? asTodos(block, md) ?? asTree(block, files) ?? asTable(block) ?? asPairs(block) ?? fence;
	});
}

// `### TODO 1 -- `core/main.c:8:2` -- Complete module entry` puts the location below the heading,
// so the heading and the table of contents show only the task.
const todoHeadings = (md) => md.replace(/^### (TODOs? [\d-]+) -- (?:(`[^`]+`) -- )?(.+)$/gm, (_, todo, at, task) => `### ${todo}: ${task}${at ? `\n\n${at}` : ''}`);

// The overview of the TODOs, each linked to the heading that explains it.
function asTodos(block, md) {
	const items = block.trimEnd().split('\n').map((l) => l.match(/^TODO (\d+)\s+(\S+)\s+(.+)$/));
	if (items.some((m) => !m)) return null;
	const heads = [...md.matchAll(/^### (TODOs? (\d+)(?:-(\d+))?: .+)$/gm)];
	const escape = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
	return `<ol class="todos not-content">${items.map(([, n, at, task]) => {
		const head = heads.find((h) => +n >= +h[2] && +n <= +(h[3] ?? h[2]));
		if (!head) throw new Error(`TODO ${n} (${task}) has no heading`);
		// The same rule as the ids that Astro gives headings.
		const id = head[1].toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/ /g, '-');
		return `<li><a href="#${id}">${escape(task[0].toUpperCase() + task.slice(1))}</a><code>${escape(at)}</code></li>`;
	}).join('')}</ol>`;
}

// The syntax-highlighting language for a provided file, by name or extension.
function lang(p) {
	const base = path.basename(p);
	if (base === 'Kbuild' || base === 'Makefile' || /\.mk$/.test(base)) return 'makefile';
	const byExt = { c: 'c', h: 'c', go: 'go', mod: 'go', sum: 'text', sh: 'bash', toml: 'toml', md: 'markdown', rs: 'rust', py: 'python', js: 'js', mjs: 'js', json: 'json', html: 'html', css: 'css' };
	return byExt[path.extname(p).slice(1)] ?? '';
}

// True only when abs is a real file inside dir. Resolving the real paths rejects a crafted
// `../` entry or a symlink, so an exercise can never pull a file from outside its own directory
// into a page.
function insideFile(dir, abs) {
	try {
		const root = fs.realpathSync(dir);
		const real = fs.realpathSync(abs);
		return (real === root || real.startsWith(root + path.sep)) && fs.statSync(real).isFile();
	} catch {
		return false;
	}
}

// The files an exercise stages into the learner's workspace, read from its exercise.toml.
// Only files under the exercise directory are read, so the private solution is never exposed.
function providedFiles(dir) {
	const toml = path.join(dir, '.rklings/exercise.toml');
	if (!fs.existsSync(toml)) return [];
	const ws = fs.readFileSync(toml, 'utf8').match(/\[workspace\]([\s\S]*?)(?:\n\[|$)/);
	if (!ws) return [];
	const arr = (key) => {
		const m = ws[1].match(new RegExp(`${key}\\s*=\\s*\\[([^\\]]*)\\]`));
		return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : [];
	};
	const editable = new Set(arr('editable'));
	return arr('files')
		.map((f) => ({ path: f, editable: editable.has(f), abs: path.join(dir, f) }))
		.filter((f) => insideFile(dir, f.abs));
}

// A "Provided files" section: each staged file in a collapsible panel with a highlighted,
// copyable code block. Editable files open by default; supplied files stay collapsed so pages
// that stage a large prior codebase remain readable.
const chevron =
	'<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>';

// The lines added in `b` versus `a`, 1-indexed, from a longest-common-subsequence walk, so the
// solution can be shown as a diff over what the exercise staged.
function diffAdded(a, b) {
	const A = a ? a.split('\n') : [], B = b.split('\n');
	const m = A.length, n = B.length;
	const dp = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
	for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--)
		dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
	const added = [];
	let i = 0, j = 0;
	while (i < m && j < n) {
		if (A[i] === B[j]) { i++; j++; }
		else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
		else added.push(++j);  // ++j: advance past the inserted line and record its 1-based number
	}
	while (j < n) added.push(++j);
	return added;
}

// Compresses [5,6,7,9] to "5-7,9" for an expressive-code ins= marker.
function ranges(nums) {
	const out = [];
	for (let i = 0; i < nums.length; i++) {
		let j = i;
		while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
		out.push(i === j ? `${nums[i]}` : `${nums[i]}-${nums[j]}`);
		i = j;
	}
	return out.join(',');
}

const attr = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// The workspace: a file tree beside one code pane, in the book's visual language. Editable files
// are marked, support files are dimmed. The first file shows; /rk-exercise.js switches the rest.
function providedSection(dir) {
	const files = providedFiles(dir);
	if (!files.length) return '';
	// Open on the first file you edit, not a support file, so you land on the work.
	const active = Math.max(0, files.findIndex((f) => f.editable));
	const tree = files.map((f, i) =>
		`<li><button type="button" class="rk-file${f.editable ? '' : ' is-support'}${i === active ? ' is-active' : ''}" id="${fileId(f.path)}" data-file="${attr(f.path)}">${attr(f.path)}${f.editable ? '<span class="rk-badge">edit</span>' : ''}</button></li>`
	).join('');
	const panes = files.map((f, i) => {
		const code = fs.readFileSync(f.abs, 'utf8').replace(/\s+$/, '');
		const fence = code.includes('```') ? '~~~' : '```';
		return `<div class="rk-pane" data-file="${attr(f.path)}"${i === active ? '' : ' hidden'}>\n\n${fence}${lang(f.path)}\n${code}\n${fence}\n\n</div>`;
	}).join('\n');
	const note = files.some((f) => f.editable) && files.some((f) => !f.editable) ? 'edit = yours to complete, the rest are support'
		: files.some((f) => f.editable) ? 'yours to complete' : 'support files to build on';
	return `\n\n## Your workspace\n\n<div class="rk-ws not-content">\n<div class="rk-ws-head"><span>workspace</span><span class="rk-ws-note">${note}</span></div>\n<div class="rk-ws-body">\n<ul class="rk-tree">${tree}</ul>\n<div class="rk-panes">\n${panes}\n</div>\n</div>\n</div>\n`;
}

// Every file of the exercise's reference solution, read recursively from .rklings/solution.
function solutionFiles(dir) {
	const root = path.join(dir, '.rklings/solution');
	if (!fs.existsSync(root)) return [];
	// Only recurse into real directories and only keep real files, so a symlink in the
	// solution tree can never read a file from outside it.
	const walk = (d, base) =>
		fs.readdirSync(d, { withFileTypes: true }).flatMap((ent) => {
			const rel = base ? `${base}/${ent.name}` : ent.name;
			const abs = path.join(d, ent.name);
			if (ent.isDirectory()) return walk(abs, rel);
			return ent.isFile() ? [{ path: rel, abs }] : [];
		});
	return walk(root, '').sort((a, b) => a.path.localeCompare(b.path));
}

// The solution: sealed behind a hold-to-reveal gate (/rk-exercise.js), shown as a diff over the
// staged files so it reads as "add this, here" rather than a re-dump. A file the solution leaves
// untouched is skipped. The gate carries data-ex so the "revealed" mark is per exercise.
function solutionSection(dir, id) {
	const files = solutionFiles(dir);
	if (!files.length) return '';
	const provided = new Map(providedFiles(dir).map((f) => [f.path, f.abs]));
	const diffs = [];
	for (const f of files) {
		const code = fs.readFileSync(f.abs, 'utf8').replace(/\s+$/, '');
		const base = provided.has(f.path) ? fs.readFileSync(provided.get(f.path), 'utf8').replace(/\s+$/, '') : '';
		const added = diffAdded(base, code);
		if (provided.has(f.path) && !added.length) continue;
		const fence = code.includes('```') ? '~~~' : '```';
		const ins = added.length ? ` ins={${ranges(added)}}` : '';
		diffs.push(`<div class="rk-pane">\n\n${fence}${lang(f.path)} title=${JSON.stringify(f.path)}${ins}\n${code}\n${fence}\n\n</div>`);
	}
	if (!diffs.length) return '';
	const lock = '<svg class="rk-lock" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
	const check = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>';
	return `\n\n## Solution\n\n<div class="rk-gate not-content" data-ex="${attr(id)}">\n<div class="rk-seal">\n${lock}\n<p class="rk-heavy">Reference solution</p>\n<p class="rk-warn">Hold to reveal it. Best once you have really tried yourself.</p>\n<button type="button" class="rk-hold" aria-label="Press and hold to reveal the solution"><span class="rk-fill"></span><span class="rk-txt">Hold to reveal</span></button>\n<p class="rk-hint">Keyboard: focus the button, then hold Space</p>\n</div>\n<div class="rk-revealed" hidden>\n<p class="rk-tag">${check}Solution revealed</p>\n<p class="rk-sub">One correct way, not the only one.</p>\n${diffs.join('\n')}\n</div>\n</div>\n`;
}

// The search description: what the exercise teaches, in the words of course.toml.
function description(e) {
	const course = fs.readFileSync(path.join(here, '../course.toml'), 'utf8');
	const manifest = fs.readFileSync(path.join(e.dir, '.rklings/exercise.toml'), 'utf8');
	const ids = [...(manifest.match(/^teaches = \[([^\]]*)\]/m)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]);
	const labels = ids.map((id) => course.match(new RegExp(`^id = "${id}"\\nlabel = "([^"]+)"`, 'm'))?.[1]).filter(Boolean);
	const name = e.title.replace(/^[A-Z]\d+:\s*/, '');
	return `${name}, a hands-on Linux rootkit exercise.${labels.length ? ` Covers ${labels.slice(0, 5).join(', ')}.` : ''}`;
}

function page(e, label, order) {
	const body = fs.readFileSync(e.readme, 'utf8').replace(/^#\s+.+\n+/, '')
		// The page opens with the mission, so it needs no heading.
		.replace(/^## Mission\n+/, '');
	const front = ['---', `title: ${JSON.stringify(e.title)}`, `description: ${JSON.stringify(description(e))}`, 'sidebar:', `  label: ${JSON.stringify(label)}`, `  order: ${order}`, '---', '', ''].join('\n');
	// The files and the solution belong to this exercise, so they come before the lead-in to the next one.
	const [exercise, ...next] = drawBlocks(todoHeadings(keepAngles(body)), providedFiles(e.dir)).split(/^(?=## Next$)/m);
	return front + exercise.trimEnd() + providedSection(e.dir) + solutionSection(e.dir, e.code) + '\n\n' + next.join('');
}

// Regenerate only the exercise pages. The .mdx pages are written by hand, so leave them be.
fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) {
	if (f.endsWith('.md')) fs.rmSync(path.join(out, f));
}

let order = 0;
for (const phase of phases()) {
	for (const slug of phase.slugs) {
		const e = bySlug[slug];
		fs.writeFileSync(path.join(out, `${slug}.md`), page(e, `${e.code}: ${e.title.replace(/^[A-Z]\d+:\s*/, '')}`, ++order));
	}
}

// A drawing whose README block changed or went away is out of date: stop instead of publishing it.
const stale = Object.keys(diagrams).filter((key) => !drawn.has(key));
if (stale.length) {
	console.error(`[-] no README block matches these keys in diagrams.mjs: ${stale.join(', ')}\n    A README diagram changed. Update its drawing, then its key.`);
	process.exit(1);
}

console.log(`[+] wrote ${order} exercise pages`);
