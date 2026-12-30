// Lets only webhook deliveries through to a local n8n, so the tunnel does not show the rest of it.
// Usage: gate.mjs LISTEN_PORT N8N_PORT

import http from 'node:http';

const [port, target] = process.argv.slice(2).map(Number);
http
	.createServer((request, response) => {
		if (request.method !== 'POST' || !request.url.startsWith('/webhook/')) {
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
