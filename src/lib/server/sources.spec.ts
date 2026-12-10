import { describe, expect, it } from 'vitest';
import { repositoryIdentity, sourceIssues, sourceState } from '../../../scripts/lib/sources.mjs';

describe('repository identity', () => {
	it('treats ssh, scp-style and https forms of one repository as the same', () => {
		const expected = 'github.com/acme/harbour';
		expect(repositoryIdentity('git@github.com:Acme/Harbour.git')).toBe(expected);
		expect(repositoryIdentity('https://github.com/acme/harbour')).toBe(expected);
		expect(repositoryIdentity('https://github.com/acme/harbour.git/')).toBe(expected);
		expect(repositoryIdentity('ssh://git@github.com/acme/harbour.git')).toBe(expected);
		expect(repositoryIdentity('https://user@github.com/acme/harbour.git')).toBe(expected);
	});

	it('rejects values that are not clone URLs', () => {
		for (const value of ['', 'harbour', 'https://github.com/acme', 'file:///tmp/harbour', 42])
			expect(repositoryIdentity(value)).toBeNull();
	});
});

describe('source field validation', () => {
	it('accepts absent fields and a usable repository with a branch', () => {
		expect(sourceIssues({})).toEqual([]);
		expect(
			sourceIssues({ repository: 'https://github.com/acme/harbour.git', branch: 'release/2' })
		).toEqual([]);
		expect(sourceIssues({ repository: 'git@github.com:acme/harbour.git' })).toEqual([]);
	});

	it('keeps credentials out of the records', () => {
		expect(sourceIssues({ repository: 'https://user:token@github.com/acme/harbour.git' })).toEqual([
			'repository must not embed a user name or credentials'
		]);
		expect(sourceIssues({ repository: 'https://user@github.com/acme/harbour.git' })).toHaveLength(
			1
		);
	});

	it('rejects unusable branches and a branch without a repository', () => {
		const repository = 'https://github.com/acme/harbour.git';
		for (const branch of ['', 'has space', '-x', 'a..b', 'trailing/', 7])
			expect(sourceIssues({ repository, branch })).toEqual(['branch must be a plain branch name']);
		expect(sourceIssues({ branch: 'main' })).toEqual(['branch needs a repository']);
	});
});

describe('source state', () => {
	const project = { repository: 'https://github.com/acme/harbour.git' };

	it('compares the recorded repository with the checkout origin', () => {
		expect(sourceState(project, { exists: true, origin: 'git@github.com:acme/harbour.git' })).toBe(
			'matches'
		);
		expect(sourceState(project, { exists: true, origin: 'git@github.com:acme/other.git' })).toBe(
			'differs'
		);
		expect(sourceState(project, { exists: true, origin: null })).toBe('no-origin');
		expect(sourceState(project, { exists: false, origin: null })).toBe('missing-source');
		expect(sourceState({}, { exists: true, origin: 'git@github.com:acme/harbour.git' })).toBe(
			'unrecorded'
		);
	});
});
