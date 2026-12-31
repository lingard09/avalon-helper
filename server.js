// 내 컴퓨터에서 실행: `node server.js`. 외부 패키지가 필요 없다.
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const api = require('./lib/api.js');
const PORT = process.env.PORT || 3000;
const FILES = { '/': ['text/html', 'index.html'], '/engine.js': ['text/javascript', 'engine.js'], '/cards.js': ['text/javascript', 'cards.js'] };

http.createServer((req, res) => {
  const p = req.url.split('?')[0];
  if (p.startsWith('/api/')) return api(req, res);
  if (!Object.hasOwn(FILES, p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': FILES[p][0] + '; charset=utf-8', 'cache-control': 'no-cache' });
  fs.createReadStream(path.join(__dirname, 'public', FILES[p][1])).pipe(res);
}).listen(PORT, () => {
  console.log(`아발론 도우미: http://localhost:${PORT}`);
  for (const a of Object.values(os.networkInterfaces()).flat()) if (a.family === 'IPv4' && !a.internal) console.log(`같은 와이파이의 폰: http://${a.address}:${PORT}`);
});
