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

const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const engineFile = url.pathname.match(/^\/engine\/(stockfish-19-lite-single\.(?:js|wasm))$/)?.[1];
    if (engineFile && (req.method === 'GET' || req.method === 'HEAD')) {
      const content = await readFile(join(root, 'node_modules', 'stockfish', 'bin', engineFile));
      res.writeHead(200, { 'content-type': types[extname(engineFile)], 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' });
      return res.end(req.method === 'HEAD' ? undefined : content);
    }
    if (url.pathname === '/api/move' && req.method === 'POST') {
      if (!process.env.GEMINI_API_KEY) return send(res, 503, { error: 'Gemini key is missing. Add GEMINI_API_KEY to .env and restart the website.' });
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 100_000) return send(res, 413, { error: 'Request too large.' });
      }
      const { fen, legalMoves, history, strategy } = JSON.parse(body);
      if (typeof fen !== 'string' || !Array.isArray(legalMoves) || !legalMoves.length || !Array.isArray(history)) return send(res, 400, { error: 'Invalid chess position.' });
      const prompt = `You are Black in a serious chess game. Choose a strong practical move against an opponent who may range from intermediate to advanced; do not handicap or intentionally blunder. Check forcing moves, hanging pieces, king safety, material, center control, development, and the opponent's best reply. Keep a coherent strategic plan across turns; continue the prior plan if sound, otherwise update it. Give only a brief public plan (one sentence, no chain-of-thought). Select only a legal move. Return JSON exactly as {"move":"e7e5","plan":"Improve the knight and pressure the center."}.\nPosition (FEN): ${fen}\nLegal UCI moves: ${legalMoves.join(', ')}\nRecent UCI history: ${history.slice(-16).join(' ')}\nPrior strategic plan: ${typeof strategy === 'string' ? strategy.slice(0, 180) : 'None yet'}`;
      const upstreamController = new AbortController();
      res.once('close', () => { if (!res.writableEnded) upstreamController.abort(); });
      const upstream = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { thinkingConfig: { thinkingLevel: 'low' }, temperature: 0.1, maxOutputTokens: 96, responseMimeType: 'application/json' } }),
        signal: AbortSignal.any([upstreamController.signal, AbortSignal.timeout(12_000)])
      });
      const data = await upstream.json();
      if (!upstream.ok) return send(res, upstream.status, { error: data.error?.message || 'Gemini could not choose a move.' });
      const raw = (data.candidates?.[0]?.content?.parts || []).map(part => part.text || '').join('').trim();
      let output = {};
      try { output = JSON.parse(raw); } catch {}
      const move = (typeof output.move === 'string' ? output.move : raw.match(/[a-h][1-8][a-h][1-8][qrbn]?/i)?.[0])?.toLowerCase();
      if (!move || !legalMoves.includes(move)) return send(res, 502, { error: 'Gemini returned an invalid move. Please try again.' });
      const nextStrategy = typeof output.plan === 'string' ? output.plan.replace(/[<>]/g, '').slice(0, 180) : '';
      return send(res, 200, { move, strategy: nextStrategy, model });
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
  if (res.destroyed) return;
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}

const port = Number(process.env.PORT || 3000);
server.listen(port, () => console.log(`Harsh Chess is ready at http://localhost:${port}`));
