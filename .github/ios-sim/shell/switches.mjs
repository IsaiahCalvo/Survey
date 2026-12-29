// What a flow asks of the Mac under the phone. /end-web-view ends the page's
// process, as an iPhone does when it needs the memory.
import { execFileSync } from 'node:child_process';
import http from 'node:http';

http.createServer((req, res) => {
  let said = 'ok';
  if (req.url === '/end-web-view') {
    try { execFileSync('pkill', ['-9', '-f', 'com.apple.WebKit.WebContent']); }
    catch (error) { said = error.status === 1 ? 'no page was running' : String(error); }
  } else said = 'unknown';
  console.log(new Date().toISOString(), req.url, said);
  res.end(said);
}).listen(4174, '127.0.0.1');
