'use strict';

const http = require('node:http');

const port = Number(process.env.PORT || 8000);
const delayMs = Math.max(0, Number(process.env.MOCK_DELAY_MS || 200));
const classes = ['car', 'bus', 'truck'];

function responseFor(name) {
  const match = /^c(\d+)_b(\d+)_t(\d+)(?:_|\.|$)/i.exec(name);
  const counts = match ? match.slice(1).map(Number) : [5, 0, 0];
  const boxes = [];
  for (let cls = 0; cls < counts.length; cls += 1) {
    for (let i = 0; i < counts[cls]; i += 1) {
      const x = i * 20;
      boxes.push({ cls: classes[cls], conf: 0.9, xyxy: [x, 0, x + 10, 10] });
    }
  }
  return { boxes, conf_threshold: 0.25, imgsz: 640 };
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', gpu: 0, port }));
    return;
  }
  if (req.method !== 'POST' || req.url !== '/v1/detect') {
    res.writeHead(404);
    res.end();
    return;
  }

  let body = '';
  req.setEncoding('utf8');
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    const name = req.headers['x-item-name'] || '';
    const attempt = Number(req.headers['x-attempt'] || 0);
    setTimeout(() => {
      if (name.includes('poison') || (name.includes('fail2') && attempt <= 2)) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'mock failure' }));
        return;
      }
      try {
        JSON.parse(body);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(responseFor(name)));
      } catch {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid JSON' }));
      }
    }, delayMs);
  });
});

server.listen(port, '0.0.0.0');
