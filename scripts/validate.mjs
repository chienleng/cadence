#!/usr/bin/env node

import { access } from 'node:fs/promises';
import { containedPath, containedDirectory, findFiles, readBoundedText } from './lib/files.mjs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sourceIssues } from './lib/sources.mjs';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const lifecycles = new Set(['active', 'maintained', 'paused', 'dormant', 'archived', 'unknown']);

async function exists(path) {
	try {
		await access(path);
		return true;
	} catch {
		return false;
	}
}

async function readJson(root, path, issues) {
	try {
		const source = await readBoundedText(root, path);
		if (!source || source.truncated) throw new Error('Unreadable JSON');
		return JSON.parse(source.text);
	} catch {
		issues.push(`${path} is missing or is not valid JSON.`);
		return null;
	}
}

export async function validateDataRoot(root = process.env.CADENCE_DATA_ROOT) {
	const dataRoot = resolve(root ?? resolve(appRoot, '..', 'cadence-workspace'));
	const issues = [];
	const configPath = resolve(dataRoot, 'cadence.config.json');
	const config = await readJson(dataRoot, configPath, issues);
	if (
		config &&
		(config.schemaVersion !== 1 ||
			typeof config.name !== 'string' ||
			!config.name.trim() ||
			typeof config.workspaceRoot !== 'string' ||
			!config.workspaceRoot.trim())
	) {
		issues.push('cadence.config.json must contain schemaVersion 1, name, and workspaceRoot.');
	}

	const workspaceRoot = config?.workspaceRoot
		? resolve(dataRoot, config.workspaceRoot)
		: resolve(dataRoot, '..');
	if (config && !(await containedDirectory(workspaceRoot, workspaceRoot))) {
		issues.push(`Workspace root does not exist: ${workspaceRoot}`);
	}

	const projectsRoot = resolve(dataRoot, 'projects');
	if ((await exists(projectsRoot)) && !(await containedDirectory(dataRoot, projectsRoot))) {
		issues.push('projects/ resolves outside the data repository.');
	}
	const definitionPaths = (
		await findFiles(dataRoot, projectsRoot, {
			accept: (path) => path.split(sep).at(-1) === 'project.json',
			limit: 10_000
		})
	).map((path) => resolve(projectsRoot, path));

	const projects = [];
	const ids = new Set();
	for (const path of definitionPaths.sort()) {
		const project = await readJson(dataRoot, path, issues);
		if (!project) continue;
		const expectedPath = relative(projectsRoot, dirname(path)).split(sep).join('/');
		if (
			typeof project.path !== 'string' ||
			typeof project.name !== 'string' ||
			typeof project.group !== 'string' ||
			typeof project.summary !== 'string' ||
			!lifecycles.has(project.lifecycle)
		) {
			issues.push(`${relative(dataRoot, path)} is missing required project metadata.`);
			continue;
		}
		if (project.path !== expectedPath) {
			issues.push(
				`${relative(dataRoot, path)} declares path "${project.path}"; expected "${expectedPath}".`
			);
			continue;
		}
		const invalidSource = sourceIssues(project);
		if (invalidSource.length) {
			issues.push(`${relative(dataRoot, path)}: ${invalidSource.join('; ')}.`);
			continue;
		}
		const id = project.path
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-|-$/g, '');
		if (ids.has(id)) issues.push(`Project paths produce duplicate URL id: ${id}`);
		ids.add(id);
		const source = resolve(workspaceRoot, project.path);
		const fromWorkspace = relative(workspaceRoot, source);
		if (
			fromWorkspace === '..' ||
			fromWorkspace.startsWith(`..${sep}`) ||
			!(await containedPath(workspaceRoot, source, { allowMissing: true }))
		) {
			issues.push(`Project path escapes workspaceRoot: ${project.path}`);
		}
		projects.push(project);
	}

	return { valid: issues.length === 0, issues, dataRoot, workspaceRoot, config, projects };
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
	const result = await validateDataRoot();
	if (!result.valid) {
		console.error(`Cadence data is invalid (${result.dataRoot}):`);
		for (const issue of result.issues) console.error(`- ${issue}`);
		process.exit(1);
	}
	console.log(
		`Cadence data is valid: ${result.projects.length} projects in ${result.config.name}.`
	);
}
