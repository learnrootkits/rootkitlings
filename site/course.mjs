// Reads the course layout straight from the repository, so the site stays in step with it.
// The ordered route and the phase headings come from course.toml; each exercise's title comes
// from the first heading of its README. Nothing here is copied into the site by hand.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Walk up from the working directory to the course root (the folder with course.toml).
// Using the running directory, not this file's URL, keeps it correct when Astro bundles
// this module into dist/ to render the home page.
function findRepo() {
	let dir = path.dirname(fileURLToPath(import.meta.url));
	for (let i = 0; i < 10; i++) {
		if (fs.existsSync(path.join(dir, 'course.toml'))) return dir;
		const up = path.dirname(dir);
		if (up === dir) break;
		dir = up;
	}
	return path.resolve(process.cwd(), '..');
}
export const repo = findRepo();
const exercises = path.join(repo, 'exercises');

// slug (the route name, without its L00 prefix) -> { code, dir, readme, title }
export const bySlug = {};
for (const name of fs.readdirSync(exercises)) {
	const m = name.match(/^([A-Z]\d+)-(.+)$/);
	if (!m) continue;
	const readme = path.join(exercises, name, 'README.md');
	if (!fs.existsSync(readme)) continue;
	const h1 = fs.readFileSync(readme, 'utf8').match(/^#\s+(.+)$/m);
	bySlug[m[2]] = {
		code: m[1],
		dir: path.join(exercises, name),
		readme,
		title: (h1 ? h1[1] : m[1]).replace(/`/g, ''),
	};
}

// The route, split into the phases that course.toml marks with comments.
export function phases() {
	const toml = fs.readFileSync(path.join(repo, 'course.toml'), 'utf8');
	const block = toml.match(/required_route\s*=\s*\[([\s\S]*?)\]/)[1];
	const out = [];
	let current = null;
	for (const raw of block.split('\n')) {
		const line = raw.trim();
		const comment = line.match(/^#\s*(.+?)\s*$/);
		if (comment) {
			current = { label: comment[1].replace(/\s*\([^)]*\)\s*$/, ''), slugs: [] };
			out.push(current);
			continue;
		}
		const slug = line.match(/^"([a-z0-9-]+)"/);
		if (slug && current && bySlug[slug[1]]) current.slugs.push(slug[1]);
	}
	return out.filter((p) => p.slugs.length);
}
