// Where a registered project's source checkout comes from. A project
// definition may record `repository` (a clone URL) and `branch` (the branch
// to check out after cloning; omitted means the remote's default) so that a
// workspace can be rebuilt on another machine from its records alone.

const SCP_STYLE = /^[\w.-]+@([\w.-]+):(.+)$/;

/** Owner/name identity of a clone URL on its host, ignoring protocol, a
 *  trailing `.git` and letter case, or null when the URL is not recognised.
 *  `git@github.com:Acme/App.git` and `https://github.com/acme/app` match.
 * @param {unknown} url */
export function repositoryIdentity(url) {
	if (typeof url !== 'string' || !url.trim()) return null;
	const value = url.trim();
	let host;
	let path;
	const scp = value.match(SCP_STYLE);
	if (scp && !value.includes('://')) {
		[, host, path] = scp;
	} else {
		try {
			const parsed = new URL(value);
			if (!['https:', 'ssh:', 'git:'].includes(parsed.protocol)) return null;
			host = parsed.hostname;
			path = parsed.pathname;
		} catch {
			return null;
		}
	}
	const name = path
		.replace(/^\/+|\/+$/g, '')
		.replace(/\.git$/, '')
		.toLowerCase();
	if (!host || !/^[^/]+\/[^/]+(\/[^/]+)*$/.test(name)) return null;
	return `${host.toLowerCase()}/${name}`;
}

/** Problems with a definition's optional source fields, phrased for the
 *  validator. An empty list means the fields are absent or usable.
 * @param {{ repository?: unknown, branch?: unknown }} project */
export function sourceIssues(project) {
	const issues = [];
	if (project.repository !== undefined) {
		if (typeof project.repository !== 'string' || !repositoryIdentity(project.repository)) {
			issues.push('repository must be an https, ssh or scp-style clone URL');
		} else if (
			/^[a-z]+:\/\/[^/]*@/i.test(project.repository) &&
			!/^ssh:/i.test(project.repository)
		) {
			// https://user@host/… or https://user:token@host/… would put credentials in the records.
			issues.push('repository must not embed a user name or credentials');
		}
	}
	if (project.branch !== undefined) {
		if (
			typeof project.branch !== 'string' ||
			!/^[\w./-]+$/.test(project.branch) ||
			project.branch.includes('..') ||
			project.branch.startsWith('-') ||
			project.branch.startsWith('/') ||
			project.branch.endsWith('/')
		) {
			issues.push('branch must be a plain branch name');
		} else if (project.repository === undefined) {
			issues.push('branch needs a repository');
		}
	}
	return issues;
}

/** How a recorded repository relates to the checkout's actual origin.
 * @param {{ repository?: string }} project
 * @param {{ exists: boolean, origin: string | null }} checkout
 * @returns {'matches' | 'differs' | 'unrecorded' | 'missing-source' | 'no-origin'} */
export function sourceState(project, checkout) {
	if (!checkout.exists) return project.repository ? 'missing-source' : 'unrecorded';
	if (!project.repository) return 'unrecorded';
	if (!checkout.origin) return 'no-origin';
	return repositoryIdentity(project.repository) === repositoryIdentity(checkout.origin)
		? 'matches'
		: 'differs';
}
