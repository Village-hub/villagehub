import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const files = new Map(['index.html', 'editor.mjs', 'resize.mjs'].map(name =>
  ['/' + name, readFileSync(new URL(name.endsWith('.html') ? name : '../../public/cover-preview/' + name, import.meta.url))]));

createServer((request, response) => {
  const path = request.url === '/' ? '/index.html' : request.url;
  if (!files.has(path)) return response.writeHead(404).end();
  response.setHeader('Content-Type', path.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/javascript');
  response.end(files.get(path));
}).listen(8085, '127.0.0.1', () => console.log('Cover editor at http://127.0.0.1:8085/'));
