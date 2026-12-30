// A small client for the internal API of a running n8n, for the end-to-end tests.

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function connect(url) {
	let cookie = '';
	async function call(method, path, body, { allowFailure = false } = {}) {
		const response = await fetch(`${url}/rest${path}`, {
			method,
			headers: { 'content-type': 'application/json', cookie, 'browser-id': 'test' },
			body: body && JSON.stringify(body),
		});
		const text = await response.text();
		if (!response.ok && allowFailure) return null;
		assert.ok(response.ok, `${method} ${path}: ${response.status} ${text.slice(0, 500)}`);
		const set = response.headers.getSetCookie().map((c) => c.split(';')[0]);
		if (set.length > 0) cookie = set.join('; ');
		return JSON.parse(text).data;
	}

	const person = { email: 'a@example.com', password: 'Password1234' };
	const names = { firstName: 'A', lastName: 'B' };
	const isNew = await call('POST', '/owner/setup', { ...person, ...names }, { allowFailure: true });
	if (!isNew) await call('POST', '/login', { ...person, emailOrLdapLoginId: person.email });

	return {
		call,
		credential: (type, data) => call('POST', '/credentials', { name: type, type, data }),
		testCredential: (id, type, data) =>
			call('POST', '/credentials/test', { credentials: { id, name: 'x', type, data } }),
		/** Makes and activates a workflow of nodes in a row. */
		async activate(nodes) {
			const all = nodes.map((node, i) => ({ id: randomUUID(), position: [220 * i, 0], parameters: {}, ...node }));
			const connections = Object.fromEntries(
				all.slice(1).map((node, i) => [all[i].name, { main: [[{ node: node.name, type: 'main', index: 0 }]] }]),
			);
			const settings = { executionOrder: 'v1', saveDataSuccessExecution: 'all' };
			const workflow = await call('POST', '/workflows', { name: 'Test', nodes: all, connections, settings, active: false });
			const { id, versionId } = workflow;
			(await call('POST', `/workflows/${id}/activate`, { versionId }, { allowFailure: true })) ??
				(await call('PATCH', `/workflows/${id}`, { active: true, versionId }));
			return workflow;
		},
	};
}
