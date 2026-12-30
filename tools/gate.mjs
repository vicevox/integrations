// Lets only webhook deliveries through to a local app, so the tunnel does not show the rest of it.
// Usage: gate.mjs LISTEN_PORT APP_PORT PATH_PREFIX

import http from 'node:http';

const [port, target, prefix] = process.argv.slice(2);
http
	.createServer((request, response) => {
		if (request.method !== 'POST' || !request.url.startsWith(prefix)) {
			response.writeHead(404).end();
			return;
		}
		const { method, url: path, headers } = request;
		const forward = http.request({ host: '127.0.0.1', port: target, method, path, headers }, (answer) => {
			response.writeHead(answer.statusCode, answer.headers);
			answer.pipe(response);
		});
		forward.on('error', () => response.writeHead(502).end());
		request.pipe(forward);
	})
	.listen(port, '127.0.0.1');
