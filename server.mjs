import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
try {
  const env = await readFile(join(root, '.env'), 'utf8');
  for (const line of env.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
  }
} catch {}

const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/move' && req.method === 'POST') {
      if (!process.env.GEMINI_API_KEY) return send(res, 503, { error: 'Gemini key is missing. Add GEMINI_API_KEY to .env and restart the website.' });
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 100_000) return send(res, 413, { error: 'Request too large.' });
      }
      const { fen, legalMoves, history } = JSON.parse(body);
      if (typeof fen !== 'string' || !Array.isArray(legalMoves) || !legalMoves.length || !Array.isArray(history)) return send(res, 400, { error: 'Invalid chess position.' });
      const prompt = `You are playing chess as Black against a strong human. Choose the strongest legal move you can. Return exactly one UCI move (examples: e7e5, e7e8q), with no punctuation or explanation. Current FEN: ${fen}\nLegal moves in UCI: ${legalMoves.join(', ')}\nMove history in UCI: ${history.join(' ')}`;
      const upstream = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { thinkingConfig: { thinkingLevel: 'high' }, temperature: 0.1 } }),
        signal: AbortSignal.timeout(45_000)
      });
      const data = await upstream.json();
      if (!upstream.ok) return send(res, upstream.status, { error: data.error?.message || 'Gemini could not choose a move.' });
      const move = (data.candidates?.[0]?.content?.parts || []).map(part => part.text || '').join('').trim().match(/[a-h][1-8][a-h][1-8][qrbn]?/i)?.[0]?.toLowerCase();
      if (!move || !legalMoves.includes(move)) return send(res, 502, { error: 'Gemini returned an invalid move. Please try again.' });
      return send(res, 200, { move, model });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed.' });
    const relative = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const path = normalize(join(root, relative));
    if (!path.startsWith(root)) return send(res, 403, { error: 'Forbidden.' });
    const content = await readFile(path);
    res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream', 'x-content-type-options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : content);
  } catch (error) {
    send(res, 500, { error: error.name === 'TimeoutError' ? 'Gemini took too long. Please try again.' : 'Something went wrong. Please try again.' });
  }
});

function send(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}

const port = Number(process.env.PORT || 3000);
server.listen(port, () => console.log(`Harsh Chess is ready at http://localhost:${port}`));
