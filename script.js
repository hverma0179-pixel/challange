import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm';

const game = new Chess();
const files = 'abcdefgh';
const glyphs = { wk:'♔', wq:'♕', wr:'♖', wb:'♗', wn:'♘', wp:'♙', bk:'♚', bq:'♛', br:'♜', bb:'♝', bn:'♞', bp:'♟' };
const board = document.querySelector('#board');
const status = document.querySelector('#status');
const note = document.querySelector('#status-note');
const historyEl = document.querySelector('#moves-list');
const turnEl = document.querySelector('#turn-indicator');
const moveCount = document.querySelector('#move-count');
const sidePanel = document.querySelector('.side-panel');
const toast = document.querySelector('#toast');
const planText = document.querySelector('#plan-text');
const planLabel = document.querySelector('#plan-label');
const modelPill = document.querySelector('#model-pill');
const opponentName = document.querySelector('#opponent-name');
const opponentSub = document.querySelector('#opponent-sub');
let selected = null;
let targets = [];
let lastMove = null;
let waiting = false;
let requestId = 0;
let aiError = '';
let aiReplyNote = '';
let activeController = null;
let strategy = '';
let toastTimer;
let stockfishOnly = false;
try { stockfishOnly = sessionStorage.getItem('harsh-chess-engine') === 'stockfish'; } catch {}
let stockfishWorker = null;
let stockfishReadyPromise = null;
let stockfishMoveResolve = null;
let stockfishSearchTimer = null;

if (stockfishOnly) setStockfishMode(false);

function render() {
  board.replaceChildren();
  const rows = game.board();
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    const squareName = `${files[col]}${8-row}`;
    const piece = rows[row][col];
    const button = document.createElement('button');
    button.type = 'button'; button.className = `square ${(row + col) % 2 ? 'dark' : 'light'}`;
    button.setAttribute('role', 'gridcell'); button.setAttribute('aria-label', `${squareName}${piece ? ` ${piece.color === 'w' ? 'white' : 'black'} ${piece.type}` : ''}`);
    if (selected === squareName) button.classList.add('selected');
    if (targets.includes(squareName)) button.classList.add('legal');
    if (lastMove?.includes(squareName)) button.classList.add('last-move');
    if (piece) { const span = document.createElement('span'); span.className = `piece ${piece.color === 'w' ? 'white-piece' : 'black-piece'}`; span.textContent = glyphs[piece.color + piece.type]; button.append(span); }
    if (col === 0) { const rank = document.createElement('span'); rank.className = 'coord rank'; rank.textContent = String(8-row); button.append(rank); }
    if (row === 7) { const file = document.createElement('span'); file.className = 'coord file'; file.textContent = files[col]; button.append(file); }
    button.addEventListener('click', () => onSquare(squareName)); board.append(button);
  }
  renderHistory(); renderStatus();
}

function onSquare(square) {
  if (waiting || game.isGameOver() || game.turn() !== 'w') return;
  if (selected && targets.includes(square)) {
    const moving = game.get(selected);
    const promotion = moving?.type === 'p' && square[1] === '8' ? 'q' : undefined;
    const move = game.move({ from: selected, to: square, promotion });
    lastMove = [move.from, move.to]; selected = null; targets = []; render();
    if (!game.isGameOver()) requestAiMove();
    return;
  }
  const piece = game.get(square);
  if (piece?.color === 'w') { selected = square; targets = game.moves({ square, verbose: true }).map(move => move.to); }
  else { selected = null; targets = []; }
  render();
}

async function requestAiMove() {
  const thisRequest = ++requestId;
  const controller = new AbortController();
  activeController = controller;
  aiError = ''; document.querySelector('#retry').hidden = true;
  document.querySelector('#thinking-meter').hidden = false;
  waiting = true; sidePanel.classList.add('thinking');
  status.textContent = stockfishOnly ? 'Stockfish is thinking' : 'Gemini is thinking'; note.textContent = stockfishOnly ? 'Running the free chess engine on this device…' : 'Asking the fast free Gemini model…'; turnEl.textContent = stockfishOnly ? 'STOCKFISH TO MOVE' : 'GEMINI TO MOVE'; render();
  try {
    let result = {};
    if (stockfishOnly) result = { move: await getStockfishMove(game.fen()), source: 'stockfish' };
    else {
      try {
        const legalMoves = game.moves({ verbose: true }).map(move => `${move.from}${move.to}${move.promotion || ''}`);
        const history = game.history({ verbose: true }).map(move => `${move.from}${move.to}${move.promotion || ''}`);
        const response = await fetch('/api/move', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fen: game.fen(), legalMoves, history, strategy }), signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || `Gemini API error (${response.status}).`);
        result = { ...data, source: 'gemini' };
      } catch (error) {
        if (thisRequest !== requestId) return;
        setStockfishMode(true);
        note.textContent = 'Gemini is busy; continuing with the free Stockfish engine.';
        showToast('Gemini is busy. Stockfish is taking over for this game.');
        result = { move: await getStockfishMove(game.fen()), source: 'stockfish' };
      }
    }
    if (thisRequest !== requestId) return;
    if (!result.move) throw new Error('The chess engine did not return a move. Please try again.');
    const move = game.move({ from: result.move.slice(0,2), to: result.move.slice(2,4), promotion: result.move[4] || 'q' });
    if (!move) throw new Error('The engine returned a move that is not legal here.');
    lastMove = [move.from, move.to];
    if (result.source === 'gemini') {
      strategy = typeof result.strategy === 'string' ? result.strategy : '';
      planText.textContent = strategy || 'Gemini chose a move without a plan note.';
      aiReplyNote = 'Gemini played. Your move.';
    } else {
      strategy = '';
      planText.textContent = 'Stockfish is calculating locally. No more Gemini requests will be sent this game.';
      aiReplyNote = 'Stockfish played. Your move.';
    }
  } catch (error) {
    if (thisRequest !== requestId) return;
    aiError = error.message; document.querySelector('#retry').hidden = false;
    showToast(error.message);
  } finally {
    if (thisRequest === requestId) {
      activeController = null;
      waiting = false; document.querySelector('#thinking-meter').hidden = true; sidePanel.classList.remove('thinking'); render();
    }
  }
}

function setStockfishMode(persist = true) {
  stockfishOnly = true;
  if (persist) { try { sessionStorage.setItem('harsh-chess-engine', 'stockfish'); } catch {} }
  modelPill.innerHTML = '<i></i> STOCKFISH · FREE CHESS ENGINE';
  opponentName.textContent = 'Stockfish Lite';
  opponentSub.textContent = 'Chess-specialist engine · on device';
  document.querySelector('#opponent-avatar').firstChild.textContent = 'S';
  planLabel.textContent = 'ENGINE MODE';
  planText.textContent = 'Stockfish runs locally. No chess position is sent to another service.';
}

function getStockfishMove(fen) {
  return ensureStockfish().then(() => new Promise((resolve, reject) => {
    if (!stockfishWorker) return reject(new Error('Stockfish could not start.'));
    clearTimeout(stockfishSearchTimer);
    stockfishMoveResolve = move => { clearTimeout(stockfishSearchTimer); stockfishMoveResolve = null; resolve(move); };
    stockfishWorker.postMessage(`position fen ${fen}`);
    stockfishWorker.postMessage('go movetime 1800');
    stockfishSearchTimer = setTimeout(() => {
      stockfishWorker?.postMessage('stop');
      if (stockfishMoveResolve) stockfishMoveResolve(null);
    }, 5_000);
  }));
}

function ensureStockfish() {
  if (stockfishReadyPromise) return stockfishReadyPromise;
  stockfishReadyPromise = new Promise((resolve, reject) => {
    try {
      stockfishWorker = new Worker('/engine/stockfish-19-lite-single.js');
      const initTimer = setTimeout(() => reject(new Error('Stockfish is taking too long to load. Please retry.')), 20_000);
      stockfishWorker.onmessage = event => {
        const line = String(event.data).trim();
        if (line === 'uciok') stockfishWorker.postMessage('isready');
        else if (line === 'readyok') { clearTimeout(initTimer); resolve(); }
        else if (line.startsWith('bestmove ') && stockfishMoveResolve) {
          const move = line.split(/\s+/)[1];
          stockfishMoveResolve(move && move !== '(none)' && move !== '0000' ? move : null);
        }
      };
      stockfishWorker.onerror = () => { clearTimeout(initTimer); reject(new Error('Stockfish failed to load. Please retry.')); };
      stockfishWorker.postMessage('uci');
    } catch { reject(new Error('Stockfish could not start in this browser.')); }
  }).catch(error => { stockfishWorker?.terminate(); stockfishWorker = null; stockfishReadyPromise = null; throw error; });
  return stockfishReadyPromise;
}

function renderHistory() {
  const history = game.history();
  moveCount.textContent = String(Math.ceil(history.length / 2)).padStart(2, '0');
  if (!history.length) { historyEl.innerHTML = '<div class="empty-moves">Your game will appear here.</div>'; return; }
  historyEl.replaceChildren();
  for (let i = 0; i < history.length; i += 2) {
    const row = document.createElement('div'); row.className = 'move-row';
    for (const value of [String(i/2 + 1).padStart(2,'0'), history[i], history[i+1] || '']) { const cell = document.createElement('span'); cell.textContent = value; cell.className = value.length === 2 && /^\d/.test(value) ? 'move-number' : 'move-san'; row.append(cell); }
    historyEl.append(row);
  }
  historyEl.scrollTop = historyEl.scrollHeight;
}

function renderStatus() {
  if (game.isCheckmate()) { status.textContent = game.turn() === 'w' ? 'Checkmate — Gemini wins' : 'Checkmate — you win!'; note.textContent = 'The game is over.'; turnEl.textContent = 'GAME OVER'; }
  else if (game.isDraw()) { status.textContent = 'Draw'; note.textContent = 'The game is over.'; turnEl.textContent = 'GAME OVER'; }
  else if (waiting) { status.textContent = stockfishOnly ? 'Stockfish is thinking' : 'Gemini is thinking'; note.textContent = stockfishOnly ? 'Running locally on this device…' : 'Waiting for Gemini’s reply…'; turnEl.textContent = stockfishOnly ? 'STOCKFISH TO MOVE' : 'GEMINI TO MOVE'; }
  else if (aiError && game.turn() === 'b') { status.textContent = stockfishOnly ? 'Stockfish needs another try' : 'Gemini needs another try'; note.textContent = aiError; turnEl.textContent = stockfishOnly ? 'STOCKFISH TO MOVE' : 'GEMINI TO MOVE'; }
  else { status.textContent = game.isCheck() ? 'Check!' : 'Your turn'; note.textContent = game.isCheck() ? 'Your king is in check.' : (aiReplyNote || 'Choose a white piece to move.'); turnEl.textContent = 'WHITE TO MOVE'; }
}

function showToast(message) { toast.textContent = message; toast.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 4000); }

document.querySelector('#retry').addEventListener('click', requestAiMove);
document.querySelector('#new-game').addEventListener('click', () => { requestId++; activeController?.abort(); activeController = null; clearTimeout(stockfishSearchTimer); if (stockfishMoveResolve) stockfishMoveResolve(null); stockfishWorker?.postMessage('stop'); aiError = ''; aiReplyNote = ''; strategy = ''; if (!stockfishOnly) planText.textContent = 'Its plan will appear after the first move.'; document.querySelector('#retry').hidden = true; document.querySelector('#thinking-meter').hidden = true; game.reset(); selected = null; targets = []; lastMove = null; waiting = false; sidePanel.classList.remove('thinking'); render(); });
render();
