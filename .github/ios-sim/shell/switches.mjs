// What a flow asks of the Mac under the phone. /end-web-view ends the page's
// process, as an iPhone does when it needs the memory. /ask-sign-in has the page start
// a Google sign-in the next time it comes back (ask-sign-in.js).
import { execFileSync } from 'node:child_process';
import http from 'node:http';

let signInAsked = false;

http.createServer((req, res) => {
  let said = 'ok';
  if (req.url === '/end-web-view') {
    try { execFileSync('pkill', ['-9', '-f', 'com.apple.WebKit.WebContent']); }
    catch (error) { said = error.status === 1 ? 'no page was running' : String(error); }
  } else if (req.url === '/ask-sign-in') signInAsked = true;
  else if (req.url === '/sign-in-asked') {
    // The page asks this (ask-sign-in.js), once per flow that wants it.
    said = signInAsked ? 'yes' : 'no';
    signInAsked = false;
  } else said = 'unknown';
  console.log(new Date().toISOString(), req.url, said);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.end(said);
}).listen(4174, '127.0.0.1');
