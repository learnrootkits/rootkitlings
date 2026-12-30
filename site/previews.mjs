// What the board on the home page shows for each exercise: a sentence or two of its mission, and a few lines
// of its console. Both are read from the exercise's own README. The table only says where they start,
// and the build stops when a README no longer contains them.
import fs from 'node:fs';
import { bySlug } from './course.mjs';

// slug: [the sentences, by their first words; the first console line; how many lines to show]
const where = {
	'kernel-module': [['Build `rklings.ko`'], 'insmod /rklings/rklings.ko', 5],
	'load-cleanup': [['Create two channels'], '$ ./rklings validate L01', 5],
	'module-state': [['Create one private state object'], 'insmod /rklings/rklings.ko active=0', 3],
	'proc-status': [['Expose that value'], 'insmod /rklings/rklings.ko active=0', 3],
	'proc-control': [['Make `/proc/rklings` accept'], 'cat /proc/rklings', 5],
	'mkdir-command': [['Carry a command'], 'mkdir rklings.hello', 4],
	'shell-root': [['Make `mkdir rklings.e` give'], 'id', 5],
	'process-root': [['L06 gives root', 'Implement that operation'], "grep '^Uid:' /proc/482/status", 5],
	'mkdir-hook': [['L07 changes', 'Now implement'], "grep -E '__x64_sys_mkdir(at)?'", 3],
	'command-routing': [['Route `ping`'], 'mkdir rklings.ping', 6],
	'persistence-stealth': [['L09 gives the module'], 'mkdir rklings.persist', 6],
	'hide-targets': [['This exercise stores', 'L11 will use'], "printf 'add secret.txt'", 5],
	'dirent-filter': [['This exercise makes a file'], 'mkdir rklings.h.f.secret', 4],
	'content-filter': [['L12 applies'], 'grep backdoor /etc/passwd', 4],
	'port-filter': [['After hiding port 4444'], "grep -i ':115C ' /proc/net/tcp", 4],
	'local-control': [['M01 combines'], 'id', 4],
	'deploy': [['You start with nothing'], 'python3 copy_fail_exp.py', 4],
	'usermode-helper': [['Add a `launch` control'], 'mkdir rklings.launch./tmp/test.sh', 5],
	'agent-qualification': [['Complete two functions'], 'cat /tmp/g00-proof', 2],
	'aead-connect': [['Now add cryptography'], '$ ./rklings validate L15', 4],
	'mkdir-bridge': [['Translate authenticated'], '$ ./rklings validate L16', 5],
	'command-dispatch': [['The operator sends commands'], 'server> PING', 6],
	'remote-shell': [['Add a `SHELL` handler'], 'server> SHELL id', 4],
	'file-transfer': [['Add DOWNLOAD'], 'server> DOWNLOAD', 6],
	'remote-control': [['L15 through L19', 'M02 assembles'], 'rklings> ping', 6],
	'fileless-module': [['This exercise embeds'], "grep '^rklings ' /proc/modules", 3],
	'fileless-exec': [['This exercise eliminates'], 'readlink /proc/482/exe', 3],
	'decoy-routing': [['This exercise hides'], 'curl -s http://127.0.0.1:8080/', 4],
	'process-masquerade': [['L22 routes browsers'], 'cat /proc/412/comm', 4],
	'anti-forensics': [['L23 changes', 'This exercise identifies'], 'last | grep student', 6],
	'ghost': [['L20 through L24', 'M03 combines'], 'rklings> deploy', 4],
	'proc-shield': [['The Phase 4 getdents hook removes'], '$ ./rklings validate L25', 4],
	'pid-syscall-shield': [['L25 closed the'], '$ ./rklings validate L26', 4],
	'bind-shield': [['L13 taught you to hide a listening port'], '$ ./rklings validate L27', 4],
	'complete-rootkit': [['P00 is the final assessment', 'There is no code'], '$ ./rklings validate P00', 5],
};

// `root@victim:~# ` becomes `# `, so that a line fits. Without it, the lines are found by their command.
const short = (line) => line.replace(/^\w+@[^\s#$]*([#$])/, '$1');
const command = (line) => short(line).replace(/^# |^\$ (?!\.\/rklings)/, '');

function sentence(slug, mission, start) {
	const at = mission.indexOf(start);
	if (at < 0) throw new Error(`previews.mjs: the mission of ${slug} has no sentence that starts with "${start}"`);
	return mission.slice(at).match(/^.*?\.(?=\s|$)/)[0];
}

function consoleLines(slug, readme, start, count) {
	for (const [, block] of readme.matchAll(/^```console\n([\s\S]*?)^```$/gm)) {
		const lines = block.trimEnd().split('\n');
		const at = lines.findIndex((line, i) => command(line).startsWith(start) && i + count <= lines.length);
		if (at >= 0) return lines.slice(at, at + count).map((line) => ({ text: short(line), typed: /^([#$]|[\w-]+ ?>) /.test(short(line)) }));
	}
	throw new Error(`previews.mjs: the console of ${slug} has no ${count} lines from "${start}"`);
}

export function preview(slug) {
	const readme = fs.readFileSync(bySlug[slug].readme, 'utf8');
	// A sentence that leads in to a list ends in a colon there. The list isn't shown, so it ends in a full stop here.
	const mission = readme.match(/^## Mission\n([\s\S]*?)^## /m)[1].replace(/:\n\n/g, '.\n\n').replace(/\s+/g, ' ').trim();
	// A new exercise has no entry yet: it shows the first sentence of its mission, and no console.
	const [starts, line, count] = where[slug] ?? [[mission.slice(0, 20)]];
	return {
		mission: starts.map((s) => sentence(slug, mission, s)).join(' '),
		lines: line ? consoleLines(slug, readme, line, count) : [],
	};
}
