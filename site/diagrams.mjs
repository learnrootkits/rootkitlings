// The course's diagrams, drawn as SVG. The READMEs keep their ASCII versions, which are what a
// reader sees in a terminal; sync.mjs puts the drawing in their place on the website.
//
// Each entry is keyed by the hash of the README block it replaces. When someone edits that block,
// the key no longer matches and the build stops, so a drawing can never disagree with its source.
//
// A drawing is 720 units wide, the width of the text column, and has a second version of 360 units
// for a phone. Colors come from the .dg rules in custom.css. In a label, a leading backtick means code.
//
// The kinds of box: node; focal (red: your code or the rootkit, and nothing else); data (grey: the
// bytes or the value that the drawing is about); back (dashed: an error, or something removed).
import { createHash } from 'node:crypto';
import { bySlug } from './course.mjs';

export const keyOf = (block) => createHash('sha1').update(block).digest('hex').slice(0, 8);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Marks the code names in a sentence. Splitting on a group keeps them, at the odd positions.
const NAMES = /(insmod .+|(?=\S*\w)[^\s,;()]*[._/=<"'][^\s,;()]*(?:\([^\s()]*\))?|-E[A-Z]+)/;
const prose = (s) => (s.startsWith('`') ? `<code>${esc(s.slice(1))}</code>` : s.split(NAMES).map((part, i) => (i % 2 ? `<code>${esc(part)}</code>` : esc(part))).join(''));

// --- Parts -----------------------------------------------------------------------------------

function text(x, y, label, cls = '') {
	const code = label.startsWith('`');
	return `<text x="${x}" y="${y}" class="${`${code ? 'code' : ''} ${cls}`.trim()}">${esc(code ? label.slice(1) : label)}</text>`;
}

// A box with its lines centered. The first line is the name.
function box(x, y, w, h, lines, kind = 'node') {
	const top = y + h / 2 - lines.length * 10 + 15;
	const on = kind.includes('focal') ? ' on' : '';
	return `<rect class="${kind}" x="${x}" y="${y}" width="${w}" height="${h}"/>`
		+ lines.map((l, i) => text(x + w / 2, top + 20 * i, l, (i ? 'mid' : 'name mid') + on)).join('');
}

const zone = (x, y, w, h, label) => `<rect class="zone" x="${x}" y="${y}" width="${w}" height="${h}"/>${text(x + 20, y + 26, label, 'name')}`;

// An arrow through the given points. ends: '' (plain), 'back' (dashed), 'both'.
const wire = (points, ends = '') =>
	`<path class="wire${ends === 'back' ? ' back' : ''}" d="M${points.join(' L')}" marker-end="url(#ARROW)"${ends === 'both' ? ' marker-start="url(#ARROW)"' : ''}/>`;

const cross = (x, y) => `<path class="no" d="M${x - 6},${y - 6} l12,12 m0,-12 l-12,12"/>`;

const cells = (x, y, w, h, labels, kind = () => 'node') => labels.map((l, i) => box(x + w * i, y, w, h, [l], `${kind(i)} cell`)).join('');

// The part of a drawing that runs in the kernel.
const kernel = (y, h) => `<rect class="zone" x="8" y="${y}" width="704" height="${h}"/>${text(24, y + 28, 'Kernel', 'name')}`;
// A drawing that starts in userspace, with that name above it.
const userspace = (svg, h) => ({ svg: text(24, 26, 'Userspace', 'name') + `<g transform="translate(0 24)">${svg}</g>`, h: h + 24 });

// --- Phone layout ----------------------------------------------------------------------------

// Everything from top to bottom, with an arrow from each box to the next. An item is one of:
//   [line, ...] or { focal | data | back: [line, ...] }   a box
//   'label'                    the label of the next arrow; { both: 'label' } points both ways
//   { head: 'text' }           a title, which also interrupts the arrows; null only interrupts them
//   { zone: 'title', items }   a grey panel. With closed: true, arrows stop at its edge
//   { cols: [items, items] }   two columns that both continue from the last box
function stack(items) {
	const layers = ['', '', ''];
	const lay = (list, x, w, y, from, deep) => {
		let label = '';
		let ends = '';
		let top = !from;
		// In a panel, the arrow has already come past the title.
		let inside = deep;
		const mid = x + w / 2;
		const arrow = (to) => {
			if (from) {
				const [fx, fy] = from;
				layers[1] += wire(fx === mid ? [[fx, fy], [mid, to]] : [[fx, fy], [fx, fy + 16], [mid, fy + 16], [mid, to]], ends);
				if (label) layers[2] += text(mid + 14, (inside && fx === mid ? fy + 12 : fx === mid ? (fy + to) / 2 : (fy + 16 + to) / 2) + 5, label);
			}
			label = ends = '';
		};
		const space = () => (top ? 0 : !from ? 12 : label ? 44 : 32);
		for (const item of list) {
			if (item === null) {
				from = null;
				continue;
			}
			if (typeof item === 'string' || item.both) {
				[label, ends] = item.both ? [item.both, 'both'] : [item, ''];
				continue;
			}
			if (item.head) {
				y += top ? 18 : 40;
				layers[2] += text(x, y, item.head, 'name');
				[y, from, top] = [y + 12, null, true];
				continue;
			} else if (item.zone) {
				y += from && !item.closed ? 24 : space();
				if (item.closed) arrow(y);
				const start = item.closed || !from ? null : from;
				const [bottom, last] = lay(item.items, x, w, y + 40, start && Object.assign([...start], { label }), true);
				layers[0] += `<rect class="zone" x="${x - 16}" y="${y}" width="${w + 32}" height="${bottom + 16 - y}"/>`;
				layers[2] += text(x, y + 26, item.zone, 'name');
				label = '';
				y = bottom + 16;
				from = item.closed ? [mid, y] : last;
			} else if (item.cols) {
				y += from ? 4 : 0;
				const half = (w - 12) / 2;
				const ys = item.cols.map((c, i) => lay(c, x + (half + 12) * i, half, y, from, inside && !from)[0]);
				y = Math.max(...ys);
				from = null;
			} else {
				const kind = ['focal', 'data', 'back'].find((k) => item[k]);
				const lines = kind ? item[kind] : item;
				const h = 24 + 20 * lines.length;
				if (from?.label) label = from.label;
				if (!inside) y += space() + (from && from[0] !== mid ? 12 : 0);
				arrow(y);
				layers[2] += box(x, y, w, h, lines, kind === 'back' ? 'node back' : kind);
				y += h;
				from = [mid, y];
			}
			top = inside = false;
		}
		return [y, from];
	};
	const [y] = lay(items, 24, 312, 8, null, false);
	return { svg: layers.join(''), h: y + 8 };
}


// --- Layouts ---------------------------------------------------------------------------------

// Boxes from top to bottom. An item is an array of lines, or { focal: lines }.
function flow(items, { cx = 360, w = 400, y = 16, first = 32 } = {}) {
	let out = '';
	for (const [i, item] of items.entries()) {
		const lines = item.focal ?? item;
		const h = 24 + 20 * lines.length;
		if (i) out += wire([[cx, y - (i === 1 ? first : 32)], [cx, y]]);
		out += box(cx - w / 2, y, w, h, lines, item.focal ? 'focal' : 'node');
		y += h + (i ? 32 : first);
	}
	return { svg: out, h: y - 16, narrow: stack(items) };
}

// Boxes from left to right: [width, line, ...] each, with an arrow label between two of them.
function row(items, gap = 40) {
	const boxes = items.filter(Array.isArray);
	let x = (720 - boxes.reduce((n, b) => n + b[0], 0) - gap * (boxes.length - 1)) / 2;
	let out = '';
	let label = '';
	for (const [i, item] of items.entries()) {
		if (!Array.isArray(item)) { label = item; continue; }
		const [w, ...lines] = item;
		if (i) out += wire([[x - gap, 44], [x, 44]]) + (label ? text(x - gap / 2, 32, label, 'mid') : '');
		out += box(x, 20, w, 48, lines);
		x += w + gap;
		label = '';
	}
	return { svg: out, h: 88, narrow: stack(items.map((item) => (Array.isArray(item) ? item.slice(1) : item))) };
}

// The picture the course keeps coming back to: a program calls into the kernel, the kernel runs
// some steps from left to right, and an answer comes back up.
function crossing(call, steps, answer) {
	const gap = 36;
	const w = (672 - gap * (steps.length - 1)) / steps.length;
	const h = 24 + 20 * Math.max(...steps.map((s) => (s.focal ?? s).length));
	const bottom = 168 + h;
	return {
		narrow: stack([{ head: 'Userspace' }, call, { zone: 'Kernel', items: steps }, ...(answer ? ['back to userspace', answer] : [])]),
		...userspace(kernel(112, bottom - 96)
			+ wire([[124, 80], [124, 168]]) + (answer ? wire([[596, 168], [596, 80]]) : '')
			+ steps.slice(1).map((_, i) => wire([[24 + (w + gap) * i + w, 168 + h / 2], [24 + (w + gap) * (i + 1), 168 + h / 2]])).join('')
			+ box(24, 16, 256, 64, call) + (answer ? box(440, 16, 256, 64, answer) : '')
			+ steps.map((s, i) => box(24 + (w + gap) * i, 168, w, h, s.focal ?? s, s.focal ? 'focal' : 'node')).join(''), bottom + 32),
	};
}

// Where something lives at each stage: [place, lines] each, with the call that moves it in between.
function places(stages) {
	const x = (i) => 24 + 132 * i;
	return {
		h: 136,
		narrow: stack(stages.map((s, i) => (typeof s === 'string' ? s : { [['node', 'data', 'focal'][i / 2]]: [...s[1], s[0]] })).map((s) => s.node ?? s)),
		svg: stages.map((s, i) => (typeof s === 'string'
			? wire([[x(i) + 12, 84], [x(i) + 132, 84]]) + text(x(i) + 72, 72, s, 'mid')
			: text(x(i) + 72, 32, s[0], 'mid band') + box(x(i), 48, 144, 72, s[1], ['node', 'data', 'focal'][i / 2]))).join(''),
	};
}

// Messages over time. A message is [from, to, label, detail]; a note is [actor, lines, kind].
// The answer to an earlier message has 'back' as its fifth item.
// What the agent or the module does on its own is the rootkit's part.
function sequence(actors, events) {
	const draw = (at, w, note, width) => {
		let y = 72;
		let out = '';
		for (const e of events) {
			if (Array.isArray(e[1])) {
				const h = 16 + 20 * e[1].length;
				out += box(Math.min(at[e[0]] - note / 2, width - 4 - note), y + 8, note, h, e[1], e[2] ?? 'focal');
				y += h + 16;
				continue;
			}
			const [a, b, label, detail, back] = e;
			const mid = (at[a] + at[b]) / 2;
			y += 36;
			out += text(mid, y - 10, label, 'mid over') + wire([[at[a], y], [at[b], y]], back);
			if (detail) { out += text(mid, y + 20, detail, 'mid over'); y += 24; }
		}
		const life = at.map((x) => `<path class="life" d="M${x},56 V${y + 16}"/>`).join('');
		return { svg: life + actors.map((a, i) => box(at[i] - w / 2, 16, w, 40, [a], 'zone')).join('') + out, h: y + 24 };
	};
	const two = actors.length === 2;
	return { ...draw(two ? [140, 580] : [100, 350, 600], 160, 220, 720), narrow: draw(two ? [84, 276] : [64, 180, 296], two ? 140 : 100, two ? 220 : 144, 360) };
}

// Three records in a row, and the same row once the middle one is gone.
function removal(records, drop, w = 176) {
	const x = (i) => 152 + (w + 8) * i;
	const kept = records.filter((_, i) => i !== drop);
	const n = (i) => 12 + 114 * i;
	return {
		narrow: {
			h: 204,
			svg: text(12, 26, 'Before', 'name') + text(12, 130, 'After', 'name')
				+ kept.map((r, i) => {
					const [from, to] = [n(records.indexOf(r)) + 54, n(i) + 54];
					return wire(from === to ? [[from, 84], [to, 144]] : [[from, 84], [from, 122], [to, 122], [to, 144]]);
				}).join('')
				+ records.map((r, i) => box(n(i), 40, 108, 44, [r], i === drop ? 'node back' : 'node')).join('') + cross(n(drop) + 54, 100)
				+ kept.map((r, i) => box(n(i), 144, 108, 44, [r])).join(''),
		},
		h: 176,
		svg: text(24, 49, 'Before', 'name') + text(24, 141, 'After', 'name')
			+ kept.map((r, i) => {
				const from = x(records.indexOf(r)) + w / 2;
				const to = x(i) + w / 2;
				return wire(from === to ? [[from, 68], [to, 112]] : [[from, 68], [from, 90], [to, 90], [to, 112]]);
			}).join('')
			+ records.map((r, i) => box(x(i), 20, w, 48, [r], i === drop ? 'node back' : 'node') + (i === drop ? cross(x(i) + w - 20, 44) : '')).join('')
			+ kept.map((r, i) => box(x(i), 112, w, 48, [r])).join(''),
	};
}

const side = (...columns) => ({ svg: columns.map((c) => c.svg).join(''), h: Math.max(...columns.map((c) => c.h)) });
const LEFT = { cx: 184, w: 320, y: 48 };
const RIGHT = { cx: 536, w: 320, y: 48 };
const heads = (a, b) => text(24, 32, a, 'name') + text(376, 32, b, 'name');

const wrap = (svg, h) => ({ svg, h });

// The three parts of the rootkit and where they run.
const system3 = (operator, agent, module) => ({ narrow: stack([
	{ zone: 'Operator host', items: [['Terminal and web UI', operator]] }, { both: 'WebSocket, AES-GCM' },
	{ zone: 'Target VM', closed: true, items: [{ focal: ['Agent', agent] }, 'mkdir', { focal: ['`rklings.ko', module] }] },
]), ...wrap(zone(24, 16, 256, 120, 'Operator host') + zone(416, 16, 280, 240, 'Target VM')
	+ wire([[260, 88], [436, 88]], 'both') + text(348, 76, 'WebSocket', 'mid') + text(348, 112, 'AES-GCM', 'mid')
	+ wire([[556, 120], [556, 172]]) + text(572, 151, 'mkdir')
	+ box(44, 56, 216, 64, ['Terminal and web UI', operator]) + box(436, 56, 240, 64, ['Agent', agent], 'focal')
	+ box(436, 172, 240, 64, ['`rklings.ko', module], 'focal'), 272) });

// --- Parts of one drawing, for both of its versions ------------------------------------------

const ids = [['uid, euid, suid, fsuid', 'Uid: 1000 1000 1000 1000'], ['gid, egid, sgid, fsgid', 'Gid: 1000 1000 1000 1000']];
const creds = (x, target, kind) => wire([[x + 120, 68], [x + 176, 68]]) + wire([[x + 120, 116], [x + 176, 116]])
	+ box(x, 48, 120, 40, ['`cred']) + box(x, 96, 120, 40, ['`real_cred']) + box(x + 176, 50, 144, 84, target, kind);
const listing = (cx, cmd, call, names, result, proof) => {
	const x = cx - 160;
	return wire([[cx, 92], [cx, 146]]) + wire([[cx, 190], [cx, 218]]) + wire([[cx, 262], [cx, 290]])
		+ box(x, 48, 320, 44, [cmd]) + box(x, 146, 320, 44, [call])
		+ names.map((n, i) => box(x + 108 * i, 218, 104, 44, [n], i === 1 ? 'node back' : 'node')).join('') + cross(cx + 42, 240)
		+ box(x, 290, 320, 44, [result]) + box(x, 350, 320, 64, proof);
};
const files = (cx) => listing(cx, '`ls /tmp', '`getdents64("/tmp")', ['`notes', '`secret', '`report'], 'notes and report', ['`cat /tmp/secret', 'still prints "still here"']);
const processes = (cx) => listing(cx, '`ps', '`getdents64("/proc")', ['`1', '`1234', '`1402'], '1 and 1402', ['`kill -0 1234', 'still succeeds']);
const split = [['`P', '`I', '`N', '`G'], ['`PI', '`NG'], ['`PING']];
const keys = (x, mine, theirs, ecdh) => box(x + 16, 56, 136, 64, [`\`${mine}`, 'private']) + box(x + 160, 56, 136, 64, [`\`${theirs}`, 'public']) + box(x + 16, 152, 280, 44, [`\`${ecdh}`]);
const checks = [
	['WebSocket upgrade?'],
	['Read the first binary frame', '32 + 12 + 16 bytes or more?'],
	['Derive the shared key', 'agent public key: first 32 bytes'],
	['Decrypt the hello', 'AES-GCM with the shared key'],
];

// The phone versions of the drawings that don't come from a shared layout. The others make their own.
const at = (y, svg) => `<g transform="translate(0 ${y})">${svg}</g>`;
const smallCells = (y, labels, kind) => cells(12, y, 336 / labels.length, 44, labels, kind);
const phone = {
	'5c699cfb': stack([
		{ zone: 'Your computer', items: [['`core/main.c'], 'Kbuild', ['`rklings.ko']] }, 'stage',
		{ zone: 'Disposable VM', closed: true, items: [{ cols: [
			[['`insmod'], { focal: ['`rk_init()', 'in the kernel'] }],
			[['`rmmod'], { focal: ['`rk_exit()', 'in the kernel'] }],
		] }] },
	]),
	d4f3ba56: stack([{ head: 'Userspace' }, ['`insmod'], { zone: 'Kernel', items: [
		{ focal: ['`rk_init()', 'acquires resources'] },
		{ cols: [
			['returns 0', ['Loaded', 'until rmmod'], '`rmmod', { focal: ['`rk_exit()', 'releases them all'] }],
			['-errno', { back: ['Load fails', 'rk_exit() never runs'] }],
		] },
	] }]),
	ecdfa1c9: stack([['`rk_channel_create()', 'returns one pointer'], { cols: [
		[['A pointer', 'success'], ['IS_ERR is false', 'use the pointer']],
		[{ back: ['`ERR_PTR(-ENOMEM)', 'failure'] }, ['IS_ERR is true', 'PTR_ERR gives', '-ENOMEM']],
	] }]),
	eb3ca1cf: stack([
		{ zone: 'core/main.c', items: [['`state', 'a pointer to struct rk_state']] }, 'calls',
		{ zone: 'core/state.c', closed: true, items: [{ data: ['`bool active'] },
			null, ['`rk_state_create()', 'allocates and initializes'], null, ['`rk_state_is_active()', 'reads the stored value'], null, ['`rk_state_destroy()', 'frees the allocation']] },
	]),
	'6eafac45': stack([['1. Create state'], { zone: 'The state exists', items: [
		['2. Publish entry'], { focal: ['`/proc/rklings', 'exists, and can read the state'] }, ['3. Remove entry'],
	] }, ['4. Destroy state']]),
	'51189114': stack([{ head: 'Userspace' }, ['`printf \'0\\n\'', 'into /proc/rklings'],
		{ zone: 'Kernel', items: [{ focal: ['`rk_proc_write()', 'ubuf points to "0\\n", count is 2'] }] }]),
	'29a9b19b': wrap(text(24, 26, 'Userspace', 'name') + `<rect class="zone" x="8" y="152" width="344" height="116"/>` + text(24, 180, 'Kernel', 'name')
		+ wire([[64, 82], [64, 138]]) + cross(64, 152) + text(78, 108, 'direct read,') + text(78, 128, 'unsafe')
		+ wire([[204, 82], [204, 204]]) + text(216, 118, '`copy_from_user')
		+ box(24, 38, 312, 44, ['`ubuf']) + box(120, 204, 168, 48, ['Command byte'], 'data'), 276),
	cd372931: wrap(text(12, 24, 'Prefix, 8 bytes') + text(220, 24, 'Suffix')
		+ smallCells(36, [...'rklings.hello'].map((c) => `\`${c}`), (i) => (i < 8 ? 'node' : 'data'))
		+ wire([[232, 120], [232, 82]]) + text(232, 140, '`name + RK_PREFIX_LEN', 'mid'), 152),
	a5d4efdb: stack([{ head: 'Userspace' }, ['Shell', 'PID 1200, UID 1000'], 'starts', ['`mkdir', 'PID 1234, UID 1000'], 'system call',
		{ zone: 'Kernel', items: [{ focal: ['Your module', 'finds the parent, PID 1200'] }] }, 'root cred', ['Same shell', 'PID 1200, UID 0']]),
	b08759e5: wrap(['rcu_read_lock()', 'find the task', 'get_task_struct()', 'rcu_read_unlock()', 'use the task', 'put_task_struct()']
		.map((l, i) => text(8, 41 + 36 * i, l.includes('_') ? `\`${l}` : l) + `<path class="life" d="M8,${54 + 36 * i} H352"/>`).join('')
		+ box(172, 20, 82, 140, ['RCU', 'read', 'section']) + box(262, 92, 92, 140, ['Your', 'reference'], 'focal'), 248),
	'21261a52': stack([
		{ zone: 'struct cred', items: [['Capabilities', 'permitted, effective, and more'], null, ...ids.map(([a]) => [`\`${a}`]).flatMap((b) => [null, b])] }, 'shown in',
		{ zone: '/proc/<pid>/status', closed: true, items: ids.flatMap(([, b]) => [null, [`\`${b}`]]) },
	]),
	'95d74e93': wrap(text(20, 26, 'Before', 'name') + at(-8, creds(20, ['User cred', 'UID 1000', 'no capabilities']))
		+ text(20, 170, 'After', 'name') + at(136, creds(20, ['Root cred', 'UID 0', 'all capabilities'], 'data')), 280),
	'61770b6d': stack([['`regs', 'of the probe'], ['Argument 0'], ['`regs', 'of the syscall'], { cols: [[{ data: ['`di', 'mkdir pathname'] }], [{ data: ['`si', 'mkdirat pathname'] }]] }]),
	'6dce40fa': stack([['Register mkdir'], ['Register mkdirat'], { cols: [['succeeds', ['Keep both', 'nothing to undo']], ['fails', { back: ['Unregister', 'mkdir, and return', 'the error'] }]] }]),
	'66a6d2fa': wrap(text(8, 24, '`count = 2') + ['0', '1', '2 to 31'].map((l, i) => text([70, 194, 304][i], 54, l, 'mid')).join('')
		+ cells(8, 64, 124, 44, ['`"secret.txt"', '`"hidden_dir"']) + box(256, 64, 96, 44, ['unused'], 'node back'), 116),
	d3f967f8: wrap(box(8, 12, 236, 88, ['`d_name="notes"', '24 bytes', '`d_ino, d_type, d_reclen']) + box(8, 100, 236, 88, ['`d_name="secret"', '32 bytes', '`d_ino, d_type, d_reclen'])
		+ ['offset 0', 'offset 24', 'offset 56'].map((l, i) => text(254, 17 + 88 * i, l)).join('')
		+ wire([[262, 26], [262, 84]]) + text(274, 60, '+ d_reclen') + wire([[262, 114], [262, 172]]) + text(274, 148, '+ d_reclen'), 200),
	d8a44ce4: wrap([['Files', files], ['Processes', processes]].map(([name, draw], i) => at(436 * i,
		`<rect class="zone" x="8" y="106" width="344" height="172"/>${text(24, 134, 'Kernel', 'name')}${text(20, 32, name, 'name')}${draw(180)}`)).join(''), 862),
	'64c64c0e': stack([
		{ head: 'Hide a file' }, ['`mkdir rklings.h.f.secret'], { zone: 'Kernel', items: [['`dispatch.c', 'longest prefix match: h.f'], { focal: ['`cmd_hide_file("secret")', 'adds it to file_targets'] }] },
		{ head: 'List the directory' }, ['`ls /tmp'], { zone: 'Kernel', items: [['getdents64 kretprobe', 'in filter.c'], { focal: ['`rk_target_match()', 'compares names with file_targets'] }, ['Remove "secret"', 'memmove(), copy_to_user(),', 'and a smaller return value']] }, ['ls shows everything else'],
	]),
	b4eef5ca: stack([
		{ zone: 'Kretprobe entry, atomic', items: [['`schedule_work()'], ['`return 0']] }, 'the work runs later',
		{ zone: 'Kworker, can sleep', closed: true, items: [{ focal: ['`do_persist()'] }, ['`filp_open()', '`kernel_write()', '`filp_close()']] },
	]),
	a775146b: wrap(text(12, 26, 'Visible', 'name') + text(12, 118, 'Hidden', 'name')
		+ wire([[108, 60], [132, 60]], 'both') + wire([[228, 60], [252, 60]], 'both') + wire([[108, 152], [252, 152]], 'both')
		+ box(12, 38, 96, 44, ['Previous']) + box(132, 38, 96, 44, ['`rklings'], 'focal') + box(252, 38, 96, 44, ['Next'])
		+ box(12, 130, 96, 44, ['Previous']) + box(252, 130, 96, 44, ['Next']) + box(124, 176, 112, 60, ['`rklings', 'still runs'], 'focal back'), 244),
	ef85a848: stack([{ zone: 'Your computer', items: [{ focal: ['`rklings.ko', '`copy_fail_exp.py'] }] }, '`127.0.0.1:8088',
		{ zone: 'Target VM', closed: true, items: [['`status-check :8080', 'runs as UID 1000', 'no SSH, no sudo']] }]),
	'5b245308': wrap(text(12, 26, 'Sender writes', 'name') + box(12, 38, 256, 44, ['`PING'], 'data') + wire([[140, 82], [140, 114]])
		+ text(12, 136, 'Receiver may read', 'name')
		+ split.map((parts, i) => {
			const w = 256 / parts.length;
			return parts.map((p, j) => box(12 + w * j + (j ? 2 : 0), 150 + 56 * i, w - (j ? 2 : 0) - (j < parts.length - 1 ? 2 : 0), 40, [p])).join('') + text(284, 175 + 56 * i, ['4 reads', '2 reads', '1 read'][i]);
		}).join(''), 312),
	'78d69ee9': wrap(text(12, 24, 'Length, 4 bytes') + text(180, 24, 'Payload')
		+ smallCells(36, ['`00', '`00', '`00', '`04', '`P', '`I', '`N', '`G'], (i) => (i < 4 ? 'data' : 'node')), 88),
	'305e9599': wrap(zone(8, 8, 312, 196, 'Agent') + zone(8, 220, 312, 196, 'Server')
		+ [92, 236].map((x) => wire([[x, 112], [x, 144]]) + wire([[x, 324], [x, 356]])).join('')
		+ wire([[304, 166], [340, 166], [340, 472], [276, 472]]) + wire([[164, 400], [164, 448]]) + wire([[164, 496], [164, 540]]) + text(178, 523, 'HKDF-SHA256')
		+ at(-8, keys(8, 'agent.key', 'operator.pub', 'ECDH(agent.key, operator.pub)')) + at(204, keys(8, 'operator.key', 'agent.pub', 'ECDH(operator.key, agent.pub)'))
		+ box(52, 448, 224, 48, ['Same shared secret']) + box(52, 540, 224, 48, ['32-byte AES key'], 'data'), 596),
	'15b09136': stack([{ head: 'Before the syscall' }, ['`rklings.info\\0', 'remaining capacity'], '`mkdir', { data: ['`module_hidden=1\\n', '`file=secret.txt\\n', '`port=8443\\n\\0'] }]),
	'2640bbf2': wrap(text(4, 26, 'Request arrives', 'name')
		+ [['WebSocket upgrade?'], ['Read the first frame', '32 + 12 + 16 bytes or more?'], checks[2], checks[3]].map((c, i) => {
			const y = 40 + 96 * i;
			return wire([[122, y + 64], [122, y + 96]]) + wire([[240, y + 32], [292, y + 32]]) + text(266, y + 20, ['no', 'short', 'fails', 'fails'][i], 'mid') + box(4, y, 236, 64, c);
		}).join('')
		+ box(292, 40, 64, 64, ['Decoy', 'page']) + box(292, 136, 64, 256, ['Close'], 'node back')
		+ box(4, 424, 236, 48, ['Authenticated session']), 480),
	'94aa0258': stack([
		{ head: 'First image' }, ['Staged agent', '`/rklings/agent'], ['Load and hide the module'], { focal: ['Copy itself to a memfd', 'then exec'] },
		'the image in the memfd', ['Same PID, new program', '/proc/PID/exe points to the memfd'], ['Set the process controls', 'without loading the module again'], ['Hide the current PID'], ['Scrub the selected records'], ['WebSocket session loop'],
	]),
};

// --- Figures ---------------------------------------------------------------------------------

const entries = {};

function figure(key, slug, title, desc, drawing, caption) {
	const small = phone[key] ?? drawing.narrow;
	if (!small) throw new Error(`diagrams.mjs: ${slug} has no version for a phone`);
	const draw = ({ svg, h }, width, kind) => {
		const id = `${slug}-${kind}`;
		return `<svg class="${kind}" viewBox="0 0 ${width} ${h}" role="img" aria-labelledby="${id}-title ${id}-desc"><title id="${id}-title">${esc(title)}</title><desc id="${id}-desc">${esc(desc)}</desc>`
			+ `<defs><marker id="${id}-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0,0 L8,4 L0,8 z"/></marker></defs>`
			+ `${svg.replaceAll('ARROW', `${id}-arrow`)}</svg>`;
	};
	entries[key] = `<figure class="dg not-content">${draw(drawing, 720, 'wide')}${draw(small, 360, 'narrow')}${caption ? `<figcaption>${esc(caption)}</figcaption>` : ''}</figure>`;
}

// Kernel foundation

figure('5c699cfb', 'host-and-vm', 'Where the module is built and where it runs',
	'Kbuild turns core/main.c into rklings.ko on your computer. The module is then staged into a disposable virtual machine, where insmod runs rk_init and rmmod runs rk_exit.',
	wrap(zone(24, 16, 224, 264, 'Your computer') + zone(376, 16, 320, 264, 'Disposable VM')
		+ `<rect class="kern" x="376" y="144" width="320" height="136"/>` + text(392, 171, 'Kernel', 'name')
		+ wire([[136, 104], [136, 200]]) + text(152, 157, 'Kbuild')
		+ wire([[232, 224], [312, 224], [312, 80], [376, 80]]) + text(304, 157, 'stage', 'end')
		+ wire([[460, 104], [460, 192]]) + wire([[612, 104], [612, 192]])
		+ box(40, 56, 192, 48, ['`core/main.c']) + box(40, 200, 192, 48, ['`rklings.ko'])
		+ box(392, 56, 136, 48, ['`insmod']) + box(544, 56, 136, 48, ['`rmmod'])
		+ box(392, 192, 136, 64, ['`rk_init()', 'loaded'], 'focal') + box(544, 192, 136, 64, ['`rk_exit()', 'removed'], 'focal'), 296));

figure('2f1b626a', 'build-path', 'From source file to kernel module',
	'core/main.c is compiled into core/main.o, which is linked as rklings.o into rklings.ko.',
	row([[128, '`core/main.c'], 'compile', [128, '`core/main.o'], 'link as rklings.o', [128, '`rklings.ko']], 144));

figure('d4f3ba56', 'module-lifetime', 'What insmod and rmmod run',
	'insmod calls rk_init. If it returns 0, the module stays loaded. If it returns a negative errno, the load fails and rk_exit is never called. rmmod calls rk_exit, which releases everything rk_init acquired.',
	userspace(kernel(112, 260)
		+ wire([[116, 64], [116, 168]]) + wire([[604, 64], [604, 168]])
		+ wire([[208, 200], [284, 200]]) + text(246, 188, 'returns 0', 'mid') + wire([[436, 200], [512, 200]])
		+ wire([[116, 232], [116, 292]]) + text(132, 267, 'returns -errno')
		+ box(24, 16, 184, 48, ['`insmod']) + box(512, 16, 184, 48, ['`rmmod'])
		+ box(24, 168, 184, 64, ['`rk_init()', 'acquires resources'], 'focal') + box(284, 168, 152, 64, ['Loaded', 'until rmmod']) + box(512, 168, 184, 64, ['`rk_exit()', 'releases them all'], 'focal')
		+ box(24, 292, 184, 64, ['Load fails', 'rk_exit() never runs'], 'node back'), 388));

figure('ecdfa1c9', 'error-pointer', 'A pointer that can carry an error',
	'On success, rk_channel_create returns a valid pointer and IS_ERR is false. On failure it returns ERR_PTR(-ENOMEM), IS_ERR is true, and PTR_ERR gives back -ENOMEM.',
	wrap(wire([[216, 92], [234, 92], [234, 48], [252, 48]]) + wire([[216, 108], [234, 108], [234, 152], [252, 152]])
		+ wire([[444, 48], [480, 48]]) + wire([[444, 152], [480, 152]])
		+ box(24, 68, 192, 64, ['`rk_channel_create()', 'returns one pointer'])
		+ box(252, 16, 192, 64, ['`struct rk_channel *', 'success']) + box(480, 16, 216, 64, ['IS_ERR is false', 'use the pointer'])
		+ box(252, 120, 192, 64, ['`ERR_PTR(-ENOMEM)', 'failure'], 'node back') + box(480, 120, 216, 64, ['IS_ERR is true', 'PTR_ERR gives -ENOMEM']), 200));

figure('eb3ca1cf', 'private-state', 'Only state.c knows what the state contains',
	'core/main.c holds a pointer to struct rk_state. It calls rk_state_create to allocate and initialize it, rk_state_is_active to read the stored value, and rk_state_destroy to free it. The active field is private to core/state.c.',
	wrap(zone(24, 16, 176, 272, 'core/main.c') + zone(432, 16, 264, 272, 'core/state.c')
		+ [['rk_state_create()', 128], ['rk_state_is_active()', 188], ['rk_state_destroy()', 248]].map(([f, y]) => wire([[180, y], [452, y]]) + text(316, y - 12, `\`${f}`, 'mid')).join('')
		+ box(44, 104, 136, 168, ['`state', 'a pointer to', 'struct rk_state'])
		+ box(452, 56, 224, 40, ['`bool active'], 'data')
		+ box(452, 108, 224, 40, ['Allocate and initialize']) + box(452, 168, 224, 40, ['Read the stored value']) + box(452, 228, 224, 40, ['Free the allocation']), 304));

figure('b4d0cb24', 'state-allocation', 'The allocation and its release',
	'rk_state_alloc returns the state pointer, which is later passed to kfree.',
	row([[296, '`rk_state_alloc(sizeof(*state))'], [152, 'State pointer'], [136, '`kfree(state)']]));

figure('d7d430cf', 'proc-read', 'What happens when cat reads /proc/rklings',
	'Reading /proc/rklings runs rk_status_show. It reads the value with rk_state_is_active and writes it with seq_printf, and cat receives active=1 and a newline.',
	crossing(['`cat /proc/rklings'], [{ focal: ['`rk_status_show()', 'runs on every read'] }, ['`rk_state_is_active()', 'reads the value'], ['`seq_printf()', 'writes the text']], ['cat receives', '`active=1\\n']));

figure('6eafac45', 'proc-order', 'Unload undoes the load in reverse',
	'On load, the state is created and then the proc entry is published. On unload, the proc entry is removed first and then the state is destroyed.',
	wrap(text(112, 28, 'Load', 'mid band') + text(608, 28, 'Unload', 'mid band')
		+ [24, 200, 520, 696].map((x, i) => `<path class="life" d="M${x},${i % 3 ? 144 : 168} V196"/>`).join('')
		+ `<rect class="zone" x="24" y="40" width="672" height="128"/>` + text(360, 66, 'The state exists', 'name mid')
		+ box(200, 84, 320, 60, ['`/proc/rklings', 'exists, and can read the state'], 'focal')
		+ text(24, 216, '1. Create state') + text(200, 216, '2. Publish entry', 'mid') + text(520, 216, '3. Remove entry', 'mid') + text(696, 216, '4. Destroy state', 'end'), 232),
	'The entry lives inside the lifetime of the state, so a read can never reach freed memory.');

figure('51189114', 'proc-write', 'From printf to the write callback',
	'printf writes 0 and a newline to /proc/rklings. The kernel calls rk_proc_write, where ubuf points to those bytes and count is 2.',
	crossing(['`printf \'0\\n\'', 'into /proc/rklings'], [{ focal: ['`rk_proc_write(file, ubuf, count, position)', 'ubuf points to "0\\n", count is 2'] }]));

figure('29a9b19b', 'copy-from-user', 'Crossing from userspace into the kernel',
	'The kernel must not read ubuf directly. copy_from_user copies the command byte safely into kernel memory.',
	userspace(kernel(112, 120)
		+ wire([[260, 64], [260, 98]]) + cross(260, 112) + text(244, 90, 'direct read, unsafe', 'end')
		+ wire([[460, 64], [460, 168]]) + text(476, 90, '`copy_from_user')
		+ box(200, 16, 320, 48, ['`ubuf']) + box(376, 168, 168, 48, ['Command byte'], 'data'), 248));

// Escalation

figure('faf4cf61', 'mkdir-command', 'How a mkdir name becomes a command',
	'mkdir rklings.hello enters the kernel through a system call. The supplied layer copies the pathname and checks the prefix, then calls RK_ON_MKDIR with rklings.hello.',
	crossing(['`mkdir rklings.hello'], [['Supplied layer', 'copies the pathname'], ['Supplied check', 'compares the prefix'], { focal: ['`RK_ON_MKDIR()', '`"rklings.hello"'] }]));

figure('cd372931', 'command-prefix', 'The prefix and the suffix of a command',
	'The first 8 bytes of rklings.hello are the prefix. The suffix hello starts at name + RK_PREFIX_LEN.',
	wrap(text(74, 28, 'Prefix, 8 bytes') + text(426, 28, 'Suffix')
		+ cells(74, 40, 44, 48, [...'rklings.hello'].map((c) => `\`${c}`), (i) => (i < 8 ? 'node' : 'data'))
		+ wire([[448, 128], [448, 90]]) + text(448, 148, '`name + RK_PREFIX_LEN', 'mid'), 164));

figure('a5d4efdb', 'parent-shell', 'The shell gets root from its own child',
	'The shell, PID 1200 with UID 1000, starts mkdir as PID 1234. In the kernel, current is the mkdir process and its parent is the shell, so the module gives PID 1200 root credentials. mkdir exits and the shell continues as UID 0.',
	userspace(kernel(136, 112)
		+ wire([[224, 48], [260, 48]]) + wire([[460, 48], [496, 48]], 'back')
		+ wire([[360, 80], [360, 168]]) + text(376, 116, 'system call')
		+ wire([[476, 200], [596, 200], [596, 80]]) + text(584, 188, 'root cred', 'end')
		+ box(24, 16, 200, 64, ['Shell', 'PID 1200, UID 1000']) + box(260, 16, 200, 64, ['`mkdir', 'PID 1234, UID 1000']) + box(496, 16, 200, 64, ['Same shell', 'PID 1200, UID 0'])
		+ box(244, 168, 232, 64, ['Your module', 'finds the parent, PID 1200'], 'focal'), 264),
	'mkdir is a child of the shell. It exits, and the shell continues with the credentials it was given.');

figure('84b4c5f9', 'pid-lookup', 'From a PID number to a process',
	'The number 1234 goes to find_vpid, then to pid_task, which gives the task_struct of the process.',
	row([[96, '`1234'], [136, '`find_vpid'], [136, '`pid_task'], [152, '`task_struct']]));

const held = ['rcu_read_lock()', 'find the task', 'get_task_struct(task)', 'rcu_read_unlock()', 'use the task', 'put_task_struct(task)'];
figure('b08759e5', 'task-reference', 'What keeps the task alive at each line',
	'The RCU read section starts before the lookup and ends after get_task_struct. The reference starts at get_task_struct and ends at put_task_struct. The two overlap, so the task is protected at every line.',
	wrap(held.map((l, i) => text(24, 41 + 36 * i, l.includes('_') ? `\`${l}` : l) + `<path class="life" d="M24,${54 + 36 * i} H696"/>`).slice(0, 6).join('')
		+ box(272, 20, 200, 140, ['RCU read section', 'the task cannot be freed']) + box(488, 92, 208, 140, ['Your reference', 'the task cannot be freed'], 'focal'), 248),
	'Take the reference before leaving the RCU section. The overlap leaves no gap where the task could be freed.');

figure('21261a52', 'cred-status', 'What /proc shows of struct cred',
	'The uid, euid, suid, and fsuid fields of struct cred appear on the Uid line of the process status file. The gid fields appear on the Gid line. struct cred also holds the permitted and effective capabilities.',
	wrap(zone(24, 16, 264, 208, 'struct cred') + zone(416, 16, 280, 144, '/proc/<pid>/status')
		+ ids.map(([a, b], i) => wire([[272, 76 + 48 * i], [432, 76 + 48 * i]], 'both') + box(40, 56 + 48 * i, 232, 40, [`\`${a}`], 'node') + box(432, 56 + 48 * i, 248, 40, [`\`${b}`])).join('')
		+ box(40, 152, 232, 56, ['Capabilities', 'permitted, effective, and more']), 240));

figure('95d74e93', 'cred-swap', 'Both credential pointers change',
	'Before, task->cred and task->real_cred point to the user credentials with UID 1000 and no capabilities. After, both point to root credentials with UID 0 and full capabilities.',
	wrap(heads('Before', 'After') + creds(24, ['User cred', 'UID 1000', 'no capabilities']) + creds(376, ['Root cred', 'UID 0', 'all capabilities'], 'data'), 152),
	'cred and real_cred are fields of the process\'s task_struct.');

// Interception

figure('83ac4fff', 'mkdir-hook-path', 'One mkdir call through both handlers',
	'The entry handler copies the pathname, runs the command, saves its result, and empties the pathname. The real mkdir sees an empty path and creates nothing. The return handler replaces ENOENT with the saved result, so userspace receives success.',
	crossing(['`mkdir("rklings.e")'], [{ focal: ['Entry handler', 'copies the pathname,', 'runs the command,', 'saves its result,', 'empties the pathname'] }, ['Real mkdir', 'sees an empty path,', 'creates nothing,', 'returns ENOENT'], { focal: ['Return handler', 'replaces ENOENT', 'with the saved result'] }], ['The program', 'receives success']));

figure('61770b6d', 'syscall-registers', 'Finding the pathname in the registers',
	'Argument 0 in the probe registers points to the system call registers. In those, di holds the pathname for mkdir and si holds it for mkdirat.',
	wrap(wire([[136, 80], [184, 80]]) + wire([[304, 80], [352, 80]])
		+ wire([[488, 72], [512, 72], [512, 44], [536, 44]]) + wire([[488, 88], [512, 88], [512, 116], [536, 116]])
		+ box(24, 56, 112, 48, ['`regs', 'of the probe']) + box(184, 56, 120, 48, ['Argument 0']) + box(352, 56, 136, 48, ['`regs', 'of the syscall'])
		+ box(536, 16, 160, 56, ['`di', 'mkdir pathname'], 'data') + box(536, 88, 160, 56, ['`si', 'mkdirat pathname'], 'data'), 160));

figure('6dce40fa', 'probe-rollback', 'Registering two probes, or none',
	'The module registers mkdir, then mkdirat. If both succeed, it owns both probes. If mkdirat fails, it unregisters mkdir and returns the error.',
	wrap(wire([[184, 84], [224, 84]])
		+ wire([[408, 76], [432, 76], [432, 44], [528, 44]]) + text(484, 32, 'succeeds', 'mid')
		+ wire([[408, 92], [432, 92], [432, 124], [528, 124]]) + text(484, 112, 'fails', 'mid')
		+ box(24, 60, 160, 48, ['Register mkdir']) + box(224, 60, 184, 48, ['Register mkdirat'])
		+ box(528, 20, 168, 48, ['Keep both probes']) + box(528, 92, 168, 64, ['Unregister mkdir', 'return the error'], 'node back'), 172));

// The columns of the command name and of its argument stand above the columns of the table.
const routing = (x, name, handler, parts) => {
	const [prefix, command, dot, argument] = parts;
	const from = x + name;
	const at = [x, x + prefix, x + prefix + command, x + prefix + command + dot];
	return wrap(text(at[0], 24, 'Prefix') + text(at[1], 24, 'Command') + text(at[3], 24, 'Argument')
		+ wire([[at[1] + command / 2, 80], [at[1] + command / 2, 156]]) + wire([[at[3] + argument / 2, 80], [at[3] + argument / 2, 156]])
		+ text(x, 142, '`rk_commands')
		+ box(at[0], 36, prefix, 44, ['`rklings.'], 'node back cell') + box(at[1], 36, command, 44, ['`e'], 'data cell') + box(at[2], 36, dot, 44, ['`.'], 'node back cell') + box(at[3], 36, argument, 44, ['`1234'], 'data cell')
		+ ['status', 'ping'].map((c, i) => box(x, 236 - 40 * i, name, 40, [`\`${c}`], 'node cell') + box(from, 236 - 40 * i, handler, 40, [`\`rk_cmd_${c}`], 'node cell')).join('')
		+ box(x, 156, name, 40, ['`e'], 'node cell') + box(from, 156, handler, 40, ['`rk_cmd_escalate'], 'focal cell')
		+ wire([[x + name / 2, 276], [x + name / 2, 324]]) + text(x + name / 2 + 12, 305, 'no match')
		+ wire([[from + handler / 2, 276], [from + handler / 2, 324]]) + text(from + handler / 2 + 12, 305, 'match')
		+ box(x, 324, name - 8, 64, ['Return', '`-ENOENT'], 'node back') + box(from + 8, 324, handler - 8, 64, ['Return', 'what the handler returns']), 400);
};
figure('1c67905b', 'command-routing', 'From a name to its handler',
	'In rklings.e.1234, the prefix and the first dot are removed. The command e selects the row of rk_commands with the handler rk_cmd_escalate, which receives the argument 1234. Its result is returned. If no name matches, the dispatcher returns -ENOENT.',
	{ ...routing(120, 200, 280, [120, 80, 40, 240]), narrow: routing(12, 148, 188, [92, 76, 24, 144]) });

// Concealment

figure('66a6d2fa', 'target-list', 'The target list in memory',
	'count is 2. Slot 0 holds secret.txt, slot 1 holds hidden_dir, and slots 2 to 31 are unused.',
	wrap(text(24, 68, '`count = 2') + text(248, 28, '0', 'mid') + text(424, 28, '1', 'mid') + text(604, 28, '2 to 31', 'mid')
		+ cells(160, 40, 176, 48, ['`"secret.txt"', '`"hidden_dir"']) + box(512, 40, 184, 48, ['unused'], 'node back'), 104));

figure('862806e8', 'target-removal', 'Removing one name from the list',
	'The list holds secret.txt, hidden_dir, and notes. Removing hidden_dir moves notes into its place.',
	removal(['`secret.txt', '`hidden_dir', '`notes'], 1));

figure('d3f967f8', 'dirent-records', 'Two records in the getdents64 buffer',
	'The first record starts at offset 0 and is 24 bytes long. The second starts at offset 24 and is 32 bytes long. Adding d_reclen to the offset of a record gives the offset of the next one.',
	wrap(text(24, 28, 'offset 0') + text(312, 28, 'offset 24') + text(696, 28, 'offset 56', 'end')
		+ box(24, 40, 288, 88, ['`d_name="notes"', '24 bytes', '`d_ino, d_type, d_reclen'], 'node cell') + box(312, 40, 384, 88, ['`d_name="secret"', '32 bytes', '`d_ino, d_type, d_reclen'], 'node cell')
		+ wire([[24, 148], [308, 148]]) + text(168, 172, 'd_reclen = 24', 'mid') + wire([[316, 148], [696, 148]]) + text(504, 172, 'd_reclen = 32', 'mid'), 188),
	'Advance by d_reclen, not by sizeof(struct linux_dirent64).');

figure('12941486', 'dirent-removal', 'The buffer before and after filtering',
	'The buffer holds the records notes, secret, and report. The filter removes secret and moves report into its place.',
	removal(['`notes', '`secret', '`report'], 1));

figure('d8a44ce4', 'two-listings', 'One filter hides files and processes',
	'ls /tmp calls getdents64 on /tmp. The filter removes secret, so ls shows notes and report, but cat /tmp/secret still prints its text. ps reads /proc with the same call. The filter removes 1234, so that PID is missing, but kill -0 1234 still succeeds.',
	wrap(kernel(106, 172) + heads('Files', 'Processes') + files(184) + processes(536), 430),
	'The file and the process still exist.');

figure('40556210', 'getdents-probes', 'The two halves of the getdents64 probe',
	'The entry handler saves the buffer address in ri->data. The kernel fills the buffer. The return handler reads the byte count and filters the saved buffer before userspace receives the result.',
	crossing(['`getdents64()', 'fd, buffer, capacity'], [{ focal: ['Entry handler', 'saves the buffer', 'address in ri->data'] }, ['Real getdents64', 'fills the buffer'], { focal: ['Return handler', 'reads the byte count,', 'filters the buffer'] }], ['The program', 'receives the filtered list']));

figure('e7a173a1', 'read-probes', 'Filtering what cat reads',
	'cat calls ksys_read. The entry handler remembers user_buffer and count. The kernel copies the file data into user_buffer. The return handler copies the bytes into a kernel buffer, removes the matching lines, copies the shorter result back, and replaces the return value.',
	crossing(['`cat /etc/passwd'], [{ focal: ['Entry handler', 'remembers user_buffer', 'and count'] }, ['`ksys_read()', 'copies the file data', 'into user_buffer'], { focal: ['Return handler', 'copies the bytes in,', 'removes matching lines,', 'copies the rest back,', 'replaces the count'] }], ['cat receives', 'only the remaining bytes']));

figure('2d6e2f4a', 'tcp-listing', 'How /proc/net/tcp is written',
	'Reading /proc/net/tcp calls tcp4_seq_show once per connection. It writes a line with seq_printf, and seq->count advances by the number of bytes written.',
	crossing(['`cat /proc/net/tcp', 'open and read'], [['`tcp4_seq_show()', 'runs once', 'per connection'], ['`seq_printf()', 'writes one line', 'with the port'], ['`seq->count', 'advances by', 'the bytes written']]));

// The same buffer at four moments. The arrow under it is the write cursor.
const rewind = [
	[['Entry handler', 'saves the cursor'], 'focal', 2, []],
	[['`tcp4_seq_show()', 'writes the line'], 'node', 3, [['`port 4444', 'data']]],
	[['Return handler', 'takes the cursor back'], 'focal', 2, [['`port 4444', 'node back']]],
	[['Next connection', 'overwrites the line'], 'node', 3, [['`port 80', 'node']]],
];
const buffer = (x, y, w, [, , cursor, rest]) => [['`header', 'node'], ['`port 22', 'node'], ...rest].map(([l, kind], i) => box(x + w * i, y, w, 44, [l], `${kind} cell`)).join('')
	+ wire([[x + w * cursor, y + 74], [x + w * cursor, y + 48]]) + text(x + w * cursor - 12, y + 70, '`seq->count', 'end');
figure('58777d4d', 'cursor-rewind', 'Taking back the line that was just written',
	'The buffer holds the header and the line for port 22, and the entry handler saves seq->count. tcp4_seq_show writes the line for port 4444, which moves seq->count forward. The return handler sets seq->count back to the saved value. The next connection, port 80, is written over the line for port 4444.',
	{
		...wrap(rewind.map((r, i) => box(24, 16 + 104 * i, 208, 64, r[0], r[1]) + buffer(256, 16 + 104 * i, 144, r)).join(''), 416),
		narrow: wrap(rewind.map((r, i) => box(12, 8 + 184 * i, 336, 64, r[0], r[1]) + buffer(12, 84 + 184 * i, 110, r)).join(''), 724),
	},
	'The bytes of the hidden line stay in the buffer until the next line replaces them. Nothing after seq->count reaches cat.');

figure('64c64c0e', 'hide-and-list', 'One command changes what every later ls shows',
	'mkdir rklings.h.f.secret reaches dispatch.c, which matches the prefix h.f and calls cmd_hide_file, which adds secret to file_targets. Later, ls /tmp triggers the getdents64 kretprobe, which compares each name with file_targets, removes secret, and fixes the return value.',
	side({ svg: kernel(108, 332) + heads('Hide a file', 'List the directory') + wire([[344, 276], [376, 276]]), h: 0 },
		flow([['`mkdir rklings.h.f.secret'], ['`dispatch.c', 'longest prefix match: h.f'], { focal: ['`cmd_hide_file("secret")', 'adds it to file_targets'] }], { ...LEFT, first: 56 }),
		flow([['`ls /tmp'], ['getdents64 kretprobe', 'in filter.c'], { focal: ['`rk_target_match()', 'checks each d_name'] }, ['Remove "secret"', 'memmove(), copy_to_user(),', 'and a smaller return value'], ['ls shows everything else']], { ...RIGHT, first: 56 })));

// Counter-forensics (L25-L27): the unhide scanners, and the hooks that defeat them

figure('48517827', 'unhide-logic', 'How unhide decides a PID is hidden',
	'For each PID, unhide compares two answers: the listing from ps and ls /proc, and a direct probe of the PID. When the listing says the PID is absent but the direct probe finds it present, unhide reports it as hidden.',
	{ ...wrap(wire([[224, 60], [280, 60], [280, 116], [320, 116]]) + wire([[224, 184], [280, 184], [280, 140], [320, 140]])
		+ box(24, 36, 200, 48, ['The listing', 'ps, ls /proc']) + text(252, 52, 'absent', 'mid')
		+ box(24, 160, 200, 48, ['A direct probe']) + text(252, 176, 'present', 'mid')
		+ box(320, 92, 376, 72, ['Absent from the listing,', 'present to the probe,', 'so flagged as hidden']), 212),
	  narrow: stack([['The listing', 'ps, ls /proc', 'absent'], ['A direct probe', 'present'], ['Absent but present,', 'so flagged as hidden']]) },
	'The getdents hook from Phase 4 trims the listing, but it cannot change what a direct probe finds.');

figure('8065a2b7', 'proc-choke-point', 'Two paths, one choke point',
	'cd /proc/1234 goes through proc_pid_lookup, and ls /proc goes through proc_pid_readdir and proc_fill_cache. Both reach proc_pid_instantiate, the one function that builds and caches a /proc/<pid> directory, so a hook there covers every way in.',
	{ ...userspace(kernel(112, 360)
		+ wire([[152, 64], [160, 152]]) + wire([[568, 64], [560, 152]])
		+ wire([[160, 200], [160, 328]]) + wire([[560, 200], [560, 236]])
		+ wire([[440, 268], [360, 268], [360, 364], [336, 364]])
		+ wire([[188, 400], [188, 420]])
		+ box(24, 16, 256, 48, ['`cd /proc/1234']) + box(440, 16, 256, 48, ['`ls /proc'])
		+ box(40, 152, 240, 48, ['`proc_pid_lookup']) + box(440, 152, 240, 48, ['`proc_pid_readdir'])
		+ box(440, 236, 240, 64, ['`proc_fill_cache', 'once per task'])
		+ box(40, 328, 296, 72, ['`proc_pid_instantiate', 'the one choke point'], 'focal')
		+ box(40, 420, 640, 44, ['Build and cache the /proc/1234 dentry']), 472),
	  narrow: stack([{ head: 'Userspace' }, { cols: [['`cd /proc/1234'], ['`ls /proc']] },
		{ zone: 'Kernel', items: [{ cols: [['`proc_pid_lookup'], ['`proc_pid_readdir', 'proc_fill_cache']] },
			{ focal: ['`proc_pid_instantiate', 'both paths reach it'] }, ['Build and cache', 'the /proc/1234 dentry']] }]) },
	'A getdents hook alone misses the direct path. This one function is where cd and ls meet.');

figure('3b8a2889', 'instantiate-decision', 'What the hook does with each PID',
	'proc_pid_instantiate builds the directory for every PID. For a hidden PID, the hook calls d_drop and returns ERR_PTR(-ENOENT), so the lookup misses as if the PID never existed. For any other PID it returns NULL, and the directory resolves normally.',
	{ ...wrap(box(212, 16, 296, 64, ['`proc_pid_instantiate', 'your hook decides'], 'focal')
		+ wire([[360, 80], [360, 108], [180, 108], [180, 140]]) + text(180, 100, 'a hidden PID', 'mid')
		+ wire([[360, 80], [360, 108], [540, 108], [540, 140]]) + text(540, 100, 'any other PID', 'mid')
		+ box(32, 140, 296, 88, ['`d_drop, then ERR_PTR(-ENOENT)', 'the /proc/<pid> lookup misses'], 'node back')
		+ box(392, 140, 296, 88, ['`return NULL', 'the directory resolves normally']), 244),
	  narrow: stack([{ focal: ['`proc_pid_instantiate', 'your hook decides'] },
		{ cols: [['a hidden PID', { back: ['`d_drop,', '`ERR_PTR(-ENOENT)', 'lookup misses'] }], ['any other PID', ['`return NULL', 'resolves']]] }]) });

figure('f4a61455', 'two-pid-resolvers', 'Two ways in, one hook each',
	'getpgid, getsid, and the scheduler calls resolve a PID through find_task_by_vpid, which inlines pid_task, so a pid_task probe never sees them. kill reaches pid_task from outside kernel/pid.c, where a probe does see it. One hook on each resolver covers both.',
	{ ...wrap(heads('From the scheduler calls', 'From kill')
		+ wire([[180, 112], [180, 156]]) + wire([[540, 112], [540, 156]])
		+ box(24, 48, 312, 64, ['`getpgid, getsid, sched_get*']) + box(384, 48, 312, 64, ['`kill(pid, 0)'])
		+ box(24, 156, 312, 88, ['`find_task_by_vpid', 'your hook here', 'it inlines pid_task'], 'focal')
		+ box(384, 156, 312, 88, ['`pid_task', 'your hook here', 'reached from outside kernel/pid.c'], 'focal'), 256),
	  narrow: stack([{ zone: 'From the scheduler calls', items: [['`getpgid, getsid,', '`sched_get*'], { focal: ['`find_task_by_vpid', 'inlines pid_task'] }] },
		{ zone: 'From kill', items: [['`kill(pid, 0)'], { focal: ['`pid_task'] }] }]) },
	'A probe on pid_task alone misses the scheduler path, because find_task_by_vpid never calls out to it.');

figure('62f7a90e', 'bind-probe', 'The probe the listing cannot fool',
	'ss and netstat read the socket tables, so the inet_sk_diag_fill and tcp4_seq_show hooks trim the hidden port from the listing. unhide-tcp ignores the listing and binds a fresh socket to the port. The real listener holds it, so the inet_bind hook returns success to keep the port from being flagged.',
	{ ...wrap(heads('What the listing shows', 'What unhide-tcp does')
		+ wire([[180, 112], [180, 156]]) + wire([[180, 244], [180, 276]])
		+ wire([[540, 112], [540, 156]]) + wire([[540, 244], [540, 276]])
		+ box(24, 48, 312, 64, ['`ss / netstat']) + box(384, 48, 312, 64, ['`unhide-tcp'])
		+ box(24, 156, 312, 88, ['`inet_sk_diag_fill', '`tcp4_seq_show', 'your hooks trim the row'], 'focal')
		+ box(384, 156, 312, 88, ['`bind() on a fresh socket', 'the real listener holds the port'])
		+ box(24, 276, 312, 56, ['The port is absent from the listing'])
		+ box(384, 276, 312, 56, ['`inet_bind', 'your hook returns success'], 'focal'), 344),
	  narrow: stack([{ zone: 'What the listing shows', items: [['`ss / netstat'], { focal: ['`inet_sk_diag_fill,', '`tcp4_seq_show', 'trim the row'] }, ['Port absent', 'from the listing']] },
		{ zone: 'What unhide-tcp does', items: [['`unhide-tcp'], ['`bind() a fresh socket', 'listener holds the port'], { focal: ['`inet_bind', 'returns success'] }] }]) },
	'Without the inet_bind hook the bind returns EADDRINUSE, and unhide-tcp flags a port that is in use but not in ss.');

// Persistence

figure('b4eef5ca', 'deferred-work', 'Moving file access out of the kretprobe',
	'The kretprobe entry runs in atomic context, so cmd_persist only schedules persist_work and returns 0. A kworker thread later runs do_persist in process context, where filp_open, kernel_write, and filp_close can sleep.',
	wrap(zone(24, 16, 296, 180, 'Kretprobe entry, atomic') + zone(400, 16, 296, 220, 'Kworker, can sleep')
		+ wire([[300, 80], [420, 80]]) + wire([[172, 104], [172, 132]]) + wire([[548, 104], [548, 132]])
		+ box(44, 56, 256, 48, ['`schedule_work()']) + box(44, 132, 256, 48, ['`return 0'])
		+ box(420, 56, 256, 48, ['`do_persist()'], 'focal') + box(420, 132, 256, 84, ['`filp_open()', '`kernel_write()', '`filp_close()']), 252));

figure('a775146b', 'module-list', 'Leaving the module list',
	'In the kernel module list, rklings sits between the previous and the next module. When hidden, those two point to each other, and rklings still runs outside the list.',
	wrap(text(24, 45, 'Visible', 'name') + text(24, 129, 'Hidden', 'name')
		+ wire([[264, 40], [328, 40]], 'both') + wire([[488, 40], [552, 40]], 'both') + wire([[264, 124], [552, 124]], 'both')
		+ box(120, 16, 144, 48, ['Previous']) + box(328, 16, 160, 48, ['`rklings'], 'focal') + box(552, 16, 144, 48, ['Next'])
		+ box(120, 100, 144, 48, ['Previous']) + box(552, 100, 144, 48, ['Next']) + box(328, 156, 160, 64, ['`rklings', 'still runs'], 'focal back'), 236));

// Deployment and the split

figure('ef85a848', 'deploy-start', 'What you start with',
	'Your computer holds rklings.ko and copy_fail_exp.py. The target VM runs status-check on port 8080 as UID 1000, without SSH or sudo. You reach it at http://127.0.0.1:8088.',
	wrap(zone(24, 16, 216, 144, 'Your computer') + zone(448, 16, 248, 144, 'Target VM')
		+ wire([[224, 100], [464, 100]]) + text(344, 88, '`http://127.0.0.1:8088', 'mid')
		+ box(40, 56, 184, 88, ['`rklings.ko', '`copy_fail_exp.py'], 'focal') + box(464, 56, 216, 88, ['`status-check :8080', 'runs as UID 1000', 'no SSH, no sudo']), 176));

const suCopies = (w, x, y) => box(x, 12, w, 64, ['On disk', 'original bytes']) + box(x + w + 24, 12, w, 64, ['`copy_fail_exp.py', 'runs as UID 1000'], 'focal')
	+ wire([[x + w / 2, 76], [x + w / 2, 128]]) + text(x + w / 2 + 12, 107, 'read') + wire([[x + w * 1.5 + 24, 76], [x + w * 1.5 + 24, 128]]) + text(x + w * 1.5 + 36, 107, 'overwrites')
	+ box(x, 128, w * 2 + 24, 64, ['In the page cache', 'patched bytes'], 'data')
	+ wire([[x + w + 12, 192], [x + w + 12, 244]]) + text(x + w + 24, 223, 'the kernel runs this copy') + box(x, 244, w * 2 + 24, 64, ['`su', 'UID 0, no password']);
figure('b5c57a09', 'two-copies-of-su', 'Two copies of /usr/bin/su',
	'The kernel reads /usr/bin/su from the disk into the page cache. copy_fail_exp.py overwrites the copy in the page cache, and the kernel runs that copy, so su gives UID 0 without a password. The file on disk keeps its original bytes.',
	{ ...wrap(suCopies(240, 108), 320), narrow: wrap(suCopies(156, 12), 320) },
	'A check of the file on disk finds nothing wrong.');

figure('eee55c9f', 'attack-path', 'From a web form to a hidden module',
	'A command in the web form runs as UID 1000. The target connects back to port 4444 with a shell. The target downloads copy_fail_exp.py, which patches su in memory, and su gives UID 0. The target then downloads rklings.ko, loads it with insmod, and hides it with mkdir rklings.h.m.',
	sequence(['Your computer', 'Target VM'], [
		[0, 1, 'command in the web form', 'port 8088'], [1, ['status-check runs it', 'as UID 1000'], 'node'],
		[1, 0, 'callback shell', 'port 4444'],
		[0, 1, '`copy_fail_exp.py', 'port 9000'], [1, ['`su', 'patched in memory,', 'gives UID 0'], 'data'],
		[0, 1, '`rklings.ko', 'port 9000'], [1, ['`insmod rklings.ko', '`mkdir rklings.h.m', 'lsmod shows nothing']],
	]));

figure('bd660589', 'usermode-launch', 'The kernel starts a program',
	'mkdir with the name rklings.launch./tmp/agent reaches the kretprobe, which reads the launch command and its argument. call_usermodehelper then starts /tmp/agent as a new process whose parent is kthreadd, PID 2.',
	crossing(['`mkdir', '`rklings.launch./tmp/agent'], [{ focal: ['Kretprobe entry', 'command "launch", argument "/tmp/agent"'] }, ['`call_usermodehelper()', 'argv, envp, UMH_WAIT_EXEC']], ['`/tmp/agent', 'its parent is kthreadd, PID 2']));

figure('5b245308', 'partial-reads', 'One write can arrive as several reads',
	'The sender writes PING once. The receiver may read it one byte at a time in four reads, as PI and NG in two reads, or whole in one read.',
	wrap(text(24, 28, 'Sender writes', 'name') + text(312, 28, 'Receiver may read', 'name')
		+ wire([[168, 104], [240, 104], [240, 64], [312, 64]]) + wire([[168, 128], [312, 128]]) + wire([[168, 152], [240, 152], [240, 192], [312, 192]])
		+ box(24, 88, 144, 80, ['`PING'], 'data')
		+ split.map((parts, i) => {
			const w = 256 / parts.length;
			return parts.map((p, j) => box(312 + w * j + 2, 44 + 64 * i, w - 4, 40, [p])).join('') + text(588, 69 + 64 * i, ['4 reads', '2 reads', '1 read'][i]);
		}).join(''), 224));

figure('78d69ee9', 'length-frame', 'A length in front of the message',
	'The frame starts with a 4-byte length, 00 00 00 04, followed by the 4 payload bytes P, I, N, G.',
	wrap(text(72, 28, 'Length, 4 bytes') + text(360, 28, 'Payload')
		+ cells(72, 40, 72, 48, ['`00', '`00', '`00', '`04', '`P', '`I', '`N', '`G'], (i) => (i < 4 ? 'data' : 'node')), 104));

figure('305e9599', 'shared-key', 'Both sides compute the same key',
	'The agent combines its private key with the operator public key, and the server combines its private key with the agent public key. Both ECDH results are the same shared secret, and HKDF with SHA-256 derives a 32-byte AES key from it.',
	wrap(zone(24, 16, 312, 196, 'Agent') + zone(384, 16, 312, 196, 'Server')
		+ [108, 252, 468, 612].map((x) => wire([[x, 120], [x, 152]])).join('')
		+ wire([[180, 196], [180, 256], [248, 256]]) + wire([[540, 196], [540, 256], [472, 256]])
		+ wire([[360, 280], [360, 328]]) + text(376, 309, 'HKDF-SHA256')
		+ keys(24, 'agent.key', 'operator.pub', 'ECDH(agent.key, operator.pub)') + keys(384, 'operator.key', 'agent.pub', 'ECDH(operator.key, agent.pub)')
		+ box(248, 232, 224, 48, ['Same shared secret']) + box(248, 328, 224, 48, ['32-byte AES key'], 'data'), 392));

const frame = (first, bytes, rest) => ({ narrow: wrap(box(24, 8, 312, 64, [first, bytes], 'data') + box(24, 72, 312, 64, [rest, 'the rest of the frame']), 144), ...wrap(text(72, 28, bytes) + text(264, 28, 'the rest of the frame') + box(72, 40, 192, 48, [first], 'data cell') + box(264, 40, 384, 48, [rest], 'node cell'), 104) });
figure('310e91e2', 'sealed-frame', 'An encrypted frame', 'The frame is a 12-byte nonce followed by the ciphertext and its tag.', frame('Nonce', '12 bytes', 'Ciphertext and tag'));
figure('75f0bbbd', 'hello-frame', 'The hello frame', 'The frame is the 32-byte agent public key followed by the sealed hello message.', frame('`agent_pub', '32 bytes', '`AES_GCM_Seal({"t":"hello"})'));
figure('b347f876', 'hello-frame', 'The hello frame', 'The frame is the 32-byte agent public key followed by the sealed hello message.', frame('`agent_public_key', '32 bytes', '`AES_GCM_Seal({"t":"hello"})'));

figure('6b94e589', 'bridge-messages', 'From a server command to the kernel and back',
	'The server sends HIDE FILE over the encrypted WebSocket. The agent calls mkdir with rklings.h.f.x, and the kretprobe adds x to its targets. The server then sends INFO. The agent calls mkdir with rklings.info, the kernel writes its state into the buffer, and the agent returns it.',
	sequence(['Server', 'Agent', 'Kernel'], [
		[0, 1, '`{op:"HIDE FILE"}', 'encrypted WebSocket'], [1, 2, '`os.Mkdir', '`"rklings.h.f.x"'], [2, ['Kretprobe', '`target_add("x")']],
		[0, 1, '`{op:"INFO"}'], [1, 2, '`os.Mkdir', '`"rklings.info"'], [2, 1, 'state in the buffer', '', 'back'], [1, 0, '`{state:"..."}', '', 'back'],
	]));

figure('15b09136', 'info-buffer', 'The answer replaces the question',
	'Before the system call, the buffer holds rklings.info and unused capacity. After it, the same buffer holds module_hidden=1, file=secret.txt, and port=8443.',
	wrap(text(24, 32, 'Before the syscall', 'name') + text(416, 32, 'After the syscall', 'name') + wire([[304, 92], [416, 92]]) + text(360, 80, '`mkdir', 'mid')
		+ box(24, 48, 280, 88, ['`rklings.info\\0', 'remaining capacity']) + box(416, 48, 280, 88, ['`module_hidden=1\\n', '`file=secret.txt\\n', '`port=8443\\n\\0'], 'data'), 152));

// Remote operations

figure('2c0e0e43', 'dispatch-messages', 'One session of commands and results',
	'The agent opens with a hello frame. The server sends an encrypted PING and gets PONG, then sends HIDE with the argument FILE secret and gets OK.',
	sequence(['Agent', 'Server'], [
		[0, 1, 'hello frame', '`agentPubKey || AEAD(hello)'], [1, 0, 'encrypted command', '`AEAD({"op":"PING"})'], [0, 1, 'encrypted result', '`AEAD({"data":"PONG"})', 'back'],
		[1, 0, 'encrypted command', '`AEAD({"op":"HIDE","arg":"FILE secret"})'], [0, 1, 'encrypted result', '`AEAD({"data":"OK"})', 'back'],
	]));

figure('0ebfeab7', 'shell-messages', 'Running a shell command remotely',
	'The operator sends SHELL id. The agent runs sh -c id and returns its output and exit code as an encrypted result.',
	sequence(['Operator', 'Agent'], [[0, 1, 'encrypted command', '`cmd: SHELL id'], [1, ['`sh -c "id"', '`uid=0(root)...']], [1, 0, 'encrypted result', '`{"stdout":"uid=0...","exit_code":0}', 'back']]));

figure('b7f6ef3a', 'download-messages', 'Downloading a file in chunks',
	'The operator sends DOWNLOAD and a path. The agent opens the file and returns its size as encrypted JSON, then encrypted binary chunks marked 0x01, and a final 0x02 frame.',
	sequence(['Operator', 'Agent'], [
		[0, 1, 'encrypted command', '`cmd: DOWNLOAD /etc/passwd'], [1, ['`os.Open(path)']], [1, 0, 'encrypted JSON: metadata', '`{"data":{"size":1247}}', 'back'],
		[1, 0, 'encrypted binary: chunk 1', '`[0x01|..]', 'back'], [1, 0, 'encrypted binary: chunk 2', '`[0x01|..]', 'back'], [1, 0, 'encrypted binary: done', '`[0x02]', 'back'],
	]));

figure('68b6ad8e', 'upload-messages', 'Uploading a file as JSON',
	'The operator sends UPLOAD with a path and base64 data. The agent parses the JSON, decodes the data, writes the file, and returns OK.',
	sequence(['Operator', 'Agent'], [
		[0, 1, 'encrypted command: UPLOAD', '`{"path":"/tmp/x","data":"aGVs..."}'], [1, ['Parse cmd.Data', '`base64.Decode(data)', '`os.WriteFile(path, raw)']], [1, 0, 'encrypted result', '`"OK"', 'back'],
	]));

figure('89775a5a', 'operator-to-module', 'Every command crosses two boundaries',
	'The operator host sends commands over a WebSocket with AES-GCM to the agent in the target VM. The agent decrypts and executes them, and controls rklings.ko through mkdir.',
	system3('port 8080', 'decrypts and executes', 'local controls'));

// Tradecraft

figure('de3623da', 'fileless-load', 'Loading a module without a file on disk',
	'The loader executable contains the bytes of rklings.ko. It creates an anonymous file in RAM with memfd_create, writes the module there, and loads it into the running kernel with finit_module.',
	places([['On disk', ['Loader', 'holds rklings.ko']], '`memfd_create', ['In RAM', ['Unnamed file', 'gets the bytes']], '`finit_module', ['In the kernel', ['`rklings', 'loaded']]]));

figure('653fb893', 'fileless-run', 'Running a program without a file on disk',
	'The dropper process contains the agent bytes. It writes them to a memfd, then executes /proc/self/fd/N. The process keeps its PID and runs the new program, and /proc/PID/exe points to the memfd.',
	places([['On disk', ['Dropper', 'holds the agent']], 'write', ['In RAM', ['memfd', 'an unnamed file']], 'exec', ['Same PID', ['Agent', 'a new program']]]),
	'The dropper executes /proc/self/fd/N. Afterward, /proc/PID/exe points to the memfd.');

figure('2640bbf2', 'decoy-checks', 'What a request must pass to reach the operator',
	'A request that is not a WebSocket upgrade gets the decoy page. After the upgrade, the connection is closed if the first frame is too short, if key derivation fails, or if the hello does not decrypt. Otherwise the session is authenticated.',
	wrap(text(24, 32, 'Request arrives', 'name')
		+ checks.map((c, i) => {
			const y = 48 + 96 * i;
			return wire([[184, y + 64], [184, y + 96]]) + wire([[344, y + 32], [528, y + 32]]) + text(436, y + 20, ['no', 'too short', 'fails', 'fails'][i], 'mid') + box(24, y, 320, 64, c);
		}).join('')
		+ box(528, 48, 168, 64, ['Decoy page', '200 OK']) + box(528, 144, 168, 256, ['Close'], 'node back')
		+ box(24, 432, 320, 48, ['Authenticated session']), 496));

figure('f5b27524', 'masquerade-order', 'What the agent does before it connects',
	'The agent renames itself to a kernel worker, makes itself non-dumpable, and disables core dumps. It then hides its PID from ps and its binary from ls through mkdir commands, and starts the WebSocket session loop with jitter.',
	flow([['Agent starts'], { focal: ['Look like a kernel thread', '`prctl PR_SET_NAME "[kworker/0:1]"', '`prctl PR_SET_DUMPABLE 0', '`setrlimit RLIMIT_CORE 0'] }, ['Hide from ps and ls', '`mkdir rklings.h.i.<own-pid>', '`mkdir rklings.h.f.<binary-name>'], ['WebSocket session loop', 'with jitter']]));

const records = (x, w, small) => {
	const names = ['`root', '`student', '`root', '`student'];
	const mine = (i) => names[i] === '`student';
	const y = small ? 24 : 0;
	return wrap(names.map((_, i) => text(x + w * i, 26, String(384 * i))).join('') + text(small ? x : 24, small ? 58 : 66, 'Before', 'name') + text(small ? x : 24, small ? 162 : 158, 'After', 'name')
		+ names.map((_, i) => (mine(i) ? wire([[x + w * i + w / 2, 84 + y], [x + w * i + w / 2, (small ? 172 : 128)]]) : '')).join('')
		+ cells(x, 40 + (small ? 28 : 0), w, 44, names) + cells(x, small ? 172 : 128, w, 44, names.map((n, i) => (mine(i) ? '`00 00' : n)), (i) => (mine(i) ? 'data' : 'node')), small ? 228 : 184);
};
figure('3aa9d0b4', 'zeroed-records', 'Matching records become zeros',
	'The file holds four records of 384 bytes, at offsets 0, 384, 768, and 1152. The second and the fourth belong to student. After the scrub, those two contain only zeros, and all four records are still in the same place.',
	{ ...records(120, 144), narrow: records(12, 84, true) },
	'The last command no longer lists student. A tool that reads the raw file still finds the empty records.');

entries['86a5450d'] = table(['Offset', 'Size', 'Field'], [['0', '2', 'ut_type (7 = USER_PROCESS)'], ['4', '4', 'ut_pid'], ['8', '32', 'ut_line ("pts/0")'], ['40', '4', 'ut_id'], ['44', '32', 'ut_user ("student")'], ['76', '256', 'ut_host'], ['...', '', ''], ['384', '', 'next record']]);

entries['77021631'] = table(['From', 'Check', 'Result'], [['Operator', '`PING', 'PONG'], ['Operator', '`SHELL id', 'uid=0'], ['Operator', '`STATUS', 'agent info'], ['Target', '`lsmod', 'no module'], ['Target', '`ps', 'no PID'], ['Target', 'the filesystem', 'no launcher'], ['Target', '/proc/PID/exe', 'a deleted memfd']]);

const image1 = flow([['Staged agent', '`/rklings/agent'], ['Load and hide the module'], { focal: ['Copy itself to a memfd', 'then exec'] }], LEFT);
const image2 = flow([['Same PID, new program', '/proc/PID/exe points to the memfd'], ['Set the process controls', 'without loading the module again'], ['Hide the current PID'], ['Scrub the selected records'], ['WebSocket session loop']], RIGHT);
figure('94aa0258', 'two-images', 'One process, two program images',
	'The staged agent loads and hides the module, copies itself to a memfd, and executes the copy. The new program keeps the PID. It skips the module load, sets its process controls, hides its PID, scrubs the selected records, and starts the session loop.',
	side({ svg: heads('First image', 'Image in the memfd') + wire([[344, 252], [360, 252], [360, 80], [376, 80]]), h: 0 }, image1, image2));

// The whole system

figure('40a24681', 'whole-system', 'The parts of the finished rootkit',
	'On the operator host, a terminal and a web interface exchange encrypted messages with the agent in the target VM over a WebSocket. The agent controls the kernel module rklings.ko through mkdir calls.',
	system3('`127.0.0.1:8080', 'Go, in userspace', 'C, in the kernel'));

// --- Tables ----------------------------------------------------------------------------------

function tr(cols) {
	return `<tr>${cols.map((c) => `<td>${prose(c)}</td>`).join('')}</tr>`;
}

function table(head, rows) {
	return `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(tr).join('')}</tbody></table>`;
}

// A text table has a second line made only of dashes, one group per column. Null for other blocks.
export function asTable(block) {
	const [head, rule, ...rows] = block.trimEnd().split('\n');
	if (!rule || !/^-+(\s+-+)+\s*$/.test(rule)) return null;
	const starts = [...rule.matchAll(/-+/g)].map((m) => m.index);
	const cut = (line) => starts.map((s, i) => line.slice(s, starts[i + 1]).trim());
	return table(cut(head).map((h) => h[0].toUpperCase() + h.slice(1)), rows.map(cut));
}

// Aligned lines such as `rklings.e.<pid>   elevate that PID` or `no match -> -ENOENT` are a table
// without a title row. Null when a line does not fit, as in terminal output.
export function asPairs(block) {
	const rows = block.trimEnd().split('\n').map((l) => l.trimEnd().split(/\s+(?:->|--)\s+|\s{2,}/));
	if (rows.length < 2 || rows.some((r) => r.length < 2 || r.length !== rows[0].length || !r[0])) return null;
	return `<table class="pairs"><tbody>${rows.map(tr).join('')}</tbody></table>`;
}

const icon = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const FOLDER = icon('<path d="M3 6a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>');
const FILE = icon('<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5"/>');
export const fileId = (path) => `file-${path.replace(/[^\w-]+/g, '-')}`;

// A file tree, with a link from each provided file to its listing below. Null for other blocks.
export function asTree(block, files) {
	const [root, ...lines] = block.trimEnd().split('\n');
	const items = lines.map((l) => l.match(/^([│\s]*)[├└]── (.+)$/));
	if (!items.length || items.some((m) => !m)) return null;
	const provided = new Map(files.map((f) => [f.path, f]));
	const at = [];
	let out = '';
	let depth = 0;
	for (const [i, [, indent, name]] of items.entries()) {
		const level = indent.length / 4;
		for (; depth > level; depth--) out += '</ul></li>';
		at.length = level;
		at.push(name);
		const path = at.join('/');
		if ((items[i + 1]?.[1].length ?? 0) / 4 > level) {
			out += `<li>${FOLDER}<span>${esc(name)}</span><ul>`;
			depth++;
			continue;
		}
		const file = provided.get(path);
		out += `<li>${FILE}${file ? `<a href="#${fileId(path)}">${esc(name)}</a>` : `<span>${esc(name)}</span>`}${file?.editable ? '<span class="edit">edit</span>' : ''}</li>`;
	}
	return `<div class="files not-content"><p>${esc(root)}</p><ul>${out}${'</ul></li>'.repeat(depth)}</ul></div>`;
}

// What the finished rootkit is made of, with a link to the exercise that builds each part.
const built = {
	'Kernel module, in C': [['Module lifecycle', 'L00'], ['Error rollback', 'L01'], ['Private state', 'L02'], ['procfs status', 'L03'], ['procfs control', 'L04'], ['mkdir command interface', 'L05'], ['Privilege escalation', 'L06', 'L07'], ['kretprobe interception', 'L08', 'L09'], ['Target lists', 'L10'], ['Dirent filter', 'L11'], ['Content filter', 'L12'], ['Port filter', 'L13'], ['Usermode helper', 'L14'], ['Persistence and hiding', 'M00'], ['Integrated local control', 'M01']],
	'Agent, in Go': [['AEAD transport', 'L15'], ['mkdir bridge', 'L16'], ['Command dispatch', 'L17'], ['Remote shell and PTY', 'L18'], ['File transfer', 'L19'], ['Fileless module load', 'L20'], ['Fileless execution', 'L21'], ['Decoy routing', 'L22'], ['Process masquerade', 'L23'], ['Anti-forensics', 'L24']],
	'Operator, in Go': [['Terminal console'], ['Web dashboard'], ['Multi-target management']],
};
const href = Object.fromEntries(Object.entries(bySlug).map(([slug, e]) => [e.code, `/${slug}/`]));
entries['23392b44'] = `<div class="built not-content">${Object.entries(built).map(([part, items]) => `<section><h3>${part}</h3><ul>${items.map(([name, ...codes]) => `<li>${name}<span>${codes.map((c) => `<a href="${href[c]}">${c}</a>`).join(' ')}</span></li>`).join('')}</ul></section>`).join('')}</div>`;

export const diagrams = entries;
