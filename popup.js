import {
  ChessGame,
  INITIAL_FEN,
  PIECE_UNICODE,
  isWhitePiece,
  pieceColor,
  moveToUCI,
} from './engine/chess.js';
import { evaluateDetailed } from './engine/eval.js';
import { findBestMove } from './engine/search.js';
import { StockfishEngine, uciMoveToGameMove } from './engine/stockfish-adapter.js';

const game = new ChessGame(INITIAL_FEN);
const stockfish = new StockfishEngine('./lib/stockfish/stockfish-19-lite-single.js');

let selectedSquare = null; // { row, col }
let legalMovesForSelected = [];
let flipped = false;
let isEngineThinking = false;
let pendingPromotion = null; // { fromRow, fromCol, toRow, toCol, candidates }
let suggestedMoveUCI = null;
let lastChessComSignature = '';
let activeChessComTabId = null;

// Elementos DOM
const boardEl = document.getElementById('chessboard');
const statusBadgeEl = document.getElementById('status-badge');
const evalBarFillEl = document.getElementById('eval-bar-fill');
const evalBarTextEl = document.getElementById('eval-bar-text');
const promoOverlayEl = document.getElementById('promo-overlay');

const chesscomDotEl = document.getElementById('chesscom-dot');
const chesscomStatusTextEl = document.getElementById('chesscom-status-text');
const chkChesscomSyncEl = document.getElementById('chk-chesscom-sync');
const chkChesscomArrowEl = document.getElementById('chk-chesscom-arrow');
const chesscomLastMoveEl = document.getElementById('chesscom-last-move');
const chesscomBestMoveEl = document.getElementById('chesscom-best-move');
const btnSyncChesscomEl = document.getElementById('btn-sync-chesscom');

const selectEngineEl = document.getElementById('select-engine');
const stockfishOptionsEl = document.getElementById('stockfish-options');
const didacticOptionsEl = document.getElementById('didactic-options');
const selectSfDepthEl = document.getElementById('select-sf-depth');
const selectSfSkillEl = document.getElementById('select-sf-skill');

const selectModeEl = document.getElementById('select-mode');
const selectDepthEl = document.getElementById('select-depth');
const chkAlphaBetaEl = document.getElementById('chk-alphabeta');
const chkQuiescenceEl = document.getElementById('chk-quiescence');

const statNodesEl = document.getElementById('stat-nodes');
const statSecondLabelEl = document.getElementById('stat-second-label');
const statCutoffsEl = document.getElementById('stat-cutoffs');
const statTimeEl = document.getElementById('stat-time');
const statScoreEl = document.getElementById('stat-score');
const statMaterialEl = document.getElementById('stat-material');
const statPositionalEl = document.getElementById('stat-positional');
const statPvEl = document.getElementById('stat-pv');

const inputFenEl = document.getElementById('input-fen');
const moveHistoryEl = document.getElementById('move-history');

function renderBoard() {
  boardEl.innerHTML = '';
  const lastState = game.history[game.history.length - 1];
  const lastMove = lastState ? lastState.move : null;
  const inCheckColor = game.isInCheck(game.turn) ? game.turn : null;
  const kingInCheck = inCheckColor ? game.findKing(inCheckColor) : null;

  for (let i = 0; i < 64; i++) {
    const viewRow = Math.floor(i / 8);
    const viewCol = i % 8;
    const row = flipped ? 7 - viewRow : viewRow;
    const col = flipped ? 7 - viewCol : viewCol;

    const sq = document.createElement('div');
    const isLight = (row + col) % 2 === 0;
    sq.className = `square ${isLight ? 'light' : 'dark'}`;
    sq.dataset.row = row;
    sq.dataset.col = col;

    if (selectedSquare && selectedSquare.row === row && selectedSquare.col === col) {
      sq.classList.add('selected');
    }

    if (
      lastMove &&
      ((lastMove.fromRow === row && lastMove.fromCol === col) ||
        (lastMove.toRow === row && lastMove.toCol === col))
    ) {
      sq.classList.add('last-move');
    }

    if (kingInCheck && kingInCheck.row === row && kingInCheck.col === col) {
      sq.classList.add('in-check');
    }

    if (suggestedMoveUCI && suggestedMoveUCI.length >= 4) {
      const files = 'abcdefgh';
      const sFromCol = files.indexOf(suggestedMoveUCI[0]);
      const sFromRow = 8 - parseInt(suggestedMoveUCI[1], 10);
      const sToCol = files.indexOf(suggestedMoveUCI[2]);
      const sToRow = 8 - parseInt(suggestedMoveUCI[3], 10);
      if ((row === sFromRow && col === sFromCol) || (row === sToRow && col === sToCol)) {
        sq.classList.add('suggested-sq');
      }
    }

    // Coordenadas nas bordas
    if (viewCol === 0) {
      const rankLabel = document.createElement('span');
      rankLabel.className = 'coord-rank';
      rankLabel.textContent = 8 - row;
      sq.appendChild(rankLabel);
    }
    if (viewRow === 7) {
      const fileLabel = document.createElement('span');
      fileLabel.className = 'coord-file';
      fileLabel.textContent = 'abcdefgh'[col];
      sq.appendChild(fileLabel);
    }

    // Peça
    const piece = game.board[row][col];
    if (piece) {
      const pieceSpan = document.createElement('span');
      pieceSpan.className = `piece ${isWhitePiece(piece) ? 'white' : 'black'}`;
      pieceSpan.textContent = PIECE_UNICODE[piece];
      sq.appendChild(pieceSpan);
    }

    // Indicadores de lance legal
    const isLegalTarget = legalMovesForSelected.some(
      (m) => m.toRow === row && m.toCol === col
    );
    if (isLegalTarget) {
      const indicator = document.createElement('span');
      indicator.className = piece ? 'legal-capture' : 'legal-dot';
      sq.appendChild(indicator);
    }

    sq.addEventListener('click', () => handleSquareClick(row, col));
    boardEl.appendChild(sq);
  }

  updateInfoPanels();
}

function updateInfoPanels() {
  const status = game.getGameStatus();
  statusBadgeEl.className = 'status-badge';

  if (isEngineThinking) {
    statusBadgeEl.textContent = 'Motor pensando...';
    statusBadgeEl.classList.add('thinking');
  } else if (status === 'checkmate') {
    const winner = game.turn === 'w' ? 'Pretas' : 'Brancas';
    statusBadgeEl.textContent = `Xeque-mate! ${winner} vencem`;
    statusBadgeEl.classList.add('gameover');
  } else if (status === 'stalemate') {
    statusBadgeEl.textContent = 'Empate por Afogamento';
    statusBadgeEl.classList.add('gameover');
  } else if (status === 'draw_50') {
    statusBadgeEl.textContent = 'Empate (Regra dos 50 lances)';
    statusBadgeEl.classList.add('gameover');
  } else if (status === 'draw_material') {
    statusBadgeEl.textContent = 'Empate (Material insuficiente)';
    statusBadgeEl.classList.add('gameover');
  } else {
    const turnLabel = game.turn === 'w' ? 'Brancas' : 'Pretas';
    statusBadgeEl.textContent =
      status === 'check' ? `Xeque! Vez das ${turnLabel}` : `Vez das ${turnLabel}`;
  }

  // Avaliação estática atual
  const evalInfo = evaluateDetailed(game);
  statMaterialEl.textContent = evalInfo.material;
  statPositionalEl.textContent = evalInfo.positional;
  updateEvalBar(evalInfo.total);

  // FEN e histórico
  inputFenEl.value = game.toFEN();
  renderMoveHistory();
}

function updateEvalBar(scoreCp) {
  const pawns = scoreCp / 100;
  // Mapeia [-10, +10] peões para [5%, 95%] da barra
  const clamped = Math.max(-10, Math.min(10, pawns));
  const whitePct = 50 + (clamped / 10) * 45;
  evalBarFillEl.style.height = `${whitePct}%`;

  if (Math.abs(scoreCp) > 50000) {
    evalBarTextEl.textContent = scoreCp > 0 ? '+M' : '-M';
  } else {
    const sign = pawns > 0 ? '+' : '';
    evalBarTextEl.textContent = `${sign}${pawns.toFixed(1)}`;
  }
}

function renderMoveHistory() {
  if (game.history.length === 0) {
    moveHistoryEl.textContent = 'Nenhum lance ainda.';
    return;
  }
  const parts = [];
  for (let i = 0; i < game.history.length; i += 2) {
    const moveNum = Math.floor(i / 2) + 1;
    const whiteMove = moveToUCI(game.history[i].move);
    const blackMove = game.history[i + 1] ? moveToUCI(game.history[i + 1].move) : '';
    parts.push(`${moveNum}. ${whiteMove} ${blackMove}`.trim());
  }
  moveHistoryEl.textContent = parts.join('  ');
  moveHistoryEl.scrollTop = moveHistoryEl.scrollHeight;
}

function handleSquareClick(row, col) {
  if (isEngineThinking || pendingPromotion) return;

  const status = game.getGameStatus();
  if (status === 'checkmate' || status.startsWith('draw') || status === 'stalemate') {
    return;
  }

  const mode = selectModeEl.value;
  if (mode !== 'free' && game.turn !== mode) {
    return; // Não é a vez do jogador humano
  }

  // Se clicou em um destino legal da peça selecionada
  const matchingMoves = legalMovesForSelected.filter(
    (m) => m.toRow === row && m.toCol === col
  );

  if (matchingMoves.length > 0) {
    if (matchingMoves.length > 1 && matchingMoves[0].promotion) {
      // Precisa escolher peça de promoção
      pendingPromotion = matchingMoves;
      promoOverlayEl.classList.remove('hidden');
      return;
    }
    executePlayerMove(matchingMoves[0]);
    return;
  }

  // Seleciona uma peça da cor da vez
  const clickedPiece = game.board[row][col];
  if (clickedPiece && pieceColor(clickedPiece) === game.turn) {
    selectedSquare = { row, col };
    const allLegal = game.generateLegalMoves();
    legalMovesForSelected = allLegal.filter(
      (m) => m.fromRow === row && m.fromCol === col
    );
  } else {
    selectedSquare = null;
    legalMovesForSelected = [];
  }

  renderBoard();
}

function executePlayerMove(move) {
  game.makeMove(move);
  selectedSquare = null;
  legalMovesForSelected = [];
  renderBoard();

  const mode = selectModeEl.value;
  const status = game.getGameStatus();
  if (
    mode !== 'free' &&
    game.turn !== mode &&
    status !== 'checkmate' &&
    status !== 'stalemate' &&
    !status.startsWith('draw')
  ) {
    triggerEngineMove();
  }
}

async function triggerEngineMove(options = {}) {
  const { suggestOnly = false } = options;
  const status = game.getGameStatus();
  if (status === 'checkmate' || status === 'stalemate' || status.startsWith('draw')) {
    return;
  }

  isEngineThinking = true;
  updateInfoPanels();

  const engineType = selectEngineEl.value;

  if (engineType === 'stockfish') {
    try {
      const depth = parseInt(selectSfDepthEl.value, 10);
      const skillLevel = parseInt(selectSfSkillEl.value, 10);
      const fen = game.toFEN();
      const turn = game.turn;

      const result = await stockfish.analyze(fen, turn, {
        depth,
        skillLevel,
        onInfo: (info) => {
          if (info.nodes !== undefined) {
            statNodesEl.textContent = info.nodes.toLocaleString('pt-BR');
          }
          if (info.nps !== undefined) {
            statCutoffsEl.textContent = info.nps.toLocaleString('pt-BR');
          }
          if (info.timeMs !== undefined) {
            statTimeEl.textContent = `${info.timeMs} ms`;
          }
          if (info.score !== undefined) {
            updateScoreUI(info.score, info.mateIn);
          }
          if (info.pvUCI?.length) {
            statPvEl.textContent = info.pvUCI.slice(0, 8).join(' → ');
          }
        },
      });

      statNodesEl.textContent = (result.stats.nodes || 0).toLocaleString('pt-BR');
      statCutoffsEl.textContent = (result.stats.nps || 0).toLocaleString('pt-BR');
      statTimeEl.textContent = `${result.stats.timeMs || 0} ms`;
      updateScoreUI(result.score, result.mateIn);
      statPvEl.textContent = result.pvUCI.length > 0 ? result.pvUCI.slice(0, 8).join(' → ') : '-';

      suggestedMoveUCI = result.bestMoveUCI || null;
      applySuggestedMoveFeedback(suggestedMoveUCI);

      if (!suggestOnly) {
        const move = uciMoveToGameMove(game, result.bestMoveUCI);
        if (move) {
          game.makeMove(move);
        }
      }

      isEngineThinking = false;
      selectedSquare = null;
      legalMovesForSelected = [];
      renderBoard();
      updateEvalBar(result.score);
    } catch (err) {
      isEngineThinking = false;
      updateInfoPanels();
      alert(`Erro no Stockfish: ${err.message}`);
    }
    return;
  }

  // Motor Didático (JS Puro)
  setTimeout(() => {
    let depth = parseInt(selectDepthEl.value, 10);
    const useAlphaBeta = chkAlphaBetaEl.checked;
    const useQuiescence = chkQuiescenceEl.checked;

    // Proteção didática: sem Poda Alfa-Beta, profundidade 4 trava o popup
    if (!useAlphaBeta && depth > 3) {
      depth = 3;
      selectDepthEl.value = '3';
    }

    const result = findBestMove(game, { depth, useAlphaBeta, useQuiescence });

    statNodesEl.textContent = result.stats.nodes.toLocaleString('pt-BR');
    statCutoffsEl.textContent = result.stats.cutoffs.toLocaleString('pt-BR');
    statTimeEl.textContent = `${result.stats.timeMs} ms`;
    updateScoreUI(result.score, null);
    statPvEl.textContent = result.pvUCI.length > 0 ? result.pvUCI.join(' → ') : '-';

    suggestedMoveUCI = result.bestMove ? moveToUCI(result.bestMove) : null;
    applySuggestedMoveFeedback(suggestedMoveUCI);

    if (!suggestOnly && result.bestMove) {
      game.makeMove(result.bestMove);
    }

    isEngineThinking = false;
    selectedSquare = null;
    legalMovesForSelected = [];
    renderBoard();
    updateEvalBar(result.score);
  }, 20);
}

function formatReadableUCI(uci) {
  if (!uci || uci.length < 4) return '-';
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promo = uci.length > 4 ? `=${uci[4].toUpperCase()}` : '';
  return `${from} → ${to}${promo}`;
}

function applySuggestedMoveFeedback(uci) {
  chesscomBestMoveEl.textContent = formatReadableUCI(uci);
  if (activeChessComTabId && chkChesscomArrowEl.checked && uci) {
    chrome.tabs.sendMessage(activeChessComTabId, {
      type: 'SHOW_SUGGESTED_MOVE',
      uciMove: uci,
    }).catch(() => {});
  } else if (activeChessComTabId && !chkChesscomArrowEl.checked) {
    chrome.tabs.sendMessage(activeChessComTabId, {
      type: 'CLEAR_SUGGESTED_MOVE',
    }).catch(() => {});
  }
}

function updateScoreUI(scoreCp, mateIn) {
  if (mateIn !== null && mateIn !== undefined) {
    statScoreEl.textContent = `Mate em ${Math.abs(mateIn)} (${mateIn > 0 ? 'B' : 'P'})`;
  } else if (Math.abs(scoreCp) > 50000) {
    statScoreEl.textContent = scoreCp > 0 ? 'Mate (B)' : 'Mate (P)';
  } else {
    const pawns = (scoreCp / 100).toFixed(2);
    statScoreEl.textContent = `${scoreCp > 0 ? '+' : ''}${pawns}`;
  }
}

// Eventos dos botões de promoção
document.querySelectorAll('.promo-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!pendingPromotion) return;
    const chosenType = btn.dataset.piece;
    const move = pendingPromotion.find(
      (m) => m.promotion && m.promotion.toUpperCase() === chosenType
    );
    pendingPromotion = null;
    promoOverlayEl.classList.add('hidden');
    if (move) {
      executePlayerMove(move);
    }
  });
});

// Controles principais
document.getElementById('btn-new').addEventListener('click', () => {
  game.loadFEN(INITIAL_FEN);
  selectedSquare = null;
  legalMovesForSelected = [];
  statNodesEl.textContent = '-';
  statCutoffsEl.textContent = '-';
  statTimeEl.textContent = '-';
  statScoreEl.textContent = '0.00';
  statPvEl.textContent = '-';
  renderBoard();

  if (selectModeEl.value === 'b') {
    triggerEngineMove();
  }
});

document.getElementById('btn-undo').addEventListener('click', () => {
  if (isEngineThinking) return;
  const mode = selectModeEl.value;
  game.undoMove();
  // No modo contra o motor, desfaz também o lance do motor se for a vez dele
  if (mode !== 'free' && game.turn !== mode && game.history.length > 0) {
    game.undoMove();
  }
  selectedSquare = null;
  legalMovesForSelected = [];
  renderBoard();
});

document.getElementById('btn-flip').addEventListener('click', () => {
  flipped = !flipped;
  renderBoard();
});

document.getElementById('btn-engine-move').addEventListener('click', () => {
  if (!isEngineThinking) {
    triggerEngineMove();
  }
});

document.getElementById('btn-load-fen').addEventListener('click', () => {
  try {
    game.loadFEN(inputFenEl.value);
    selectedSquare = null;
    legalMovesForSelected = [];
    renderBoard();
  } catch (err) {
    alert(err.message);
  }
});

selectEngineEl.addEventListener('change', () => {
  const isStockfish = selectEngineEl.value === 'stockfish';
  stockfishOptionsEl.classList.toggle('hidden', !isStockfish);
  didacticOptionsEl.classList.toggle('hidden', isStockfish);
  statSecondLabelEl.textContent = isStockfish ? 'NPS (Nós/s)' : 'Podas Alfa-Beta';
  statNodesEl.textContent = '-';
  statCutoffsEl.textContent = '-';
  statTimeEl.textContent = '-';
  statPvEl.textContent = '-';
});

selectModeEl.addEventListener('change', () => {
  const mode = selectModeEl.value;
  if (mode === 'b') {
    flipped = true;
    renderBoard();
    if (game.turn === 'w') triggerEngineMove();
  } else if (mode === 'w') {
    flipped = false;
    renderBoard();
    if (game.turn === 'b') triggerEngineMove();
  }
});

// Integração ao vivo com o Chess.com
function handleChessComPosition(payload, forceAnalyze = false) {
  if (!payload || !payload.fen) return;

  chesscomDotEl.className = 'dot dot-online';
  chesscomStatusTextEl.textContent = 'Conectado ao Chess.com (Ao vivo)';

  if (payload.lastMoveSan) {
    chesscomLastMoveEl.textContent = payload.lastMoveSan;
  } else if (payload.highlights?.length >= 2) {
    chesscomLastMoveEl.textContent = `${payload.highlights[0]} / ${payload.highlights[1]}`;
  } else {
    chesscomLastMoveEl.textContent = 'Início';
  }

  if (!chkChesscomSyncEl.checked && !forceAnalyze) return;

  const signature = `${payload.fen}|${payload.flipped}`;
  if (!forceAnalyze && signature === lastChessComSignature) return;
  lastChessComSignature = signature;

  try {
    game.loadFEN(payload.fen);
    flipped = Boolean(payload.flipped);
    selectedSquare = null;
    legalMovesForSelected = [];
    suggestedMoveUCI = null;
    chesscomBestMoveEl.textContent = 'Calculando...';
    renderBoard();
    triggerEngineMove({ suggestOnly: true });
  } catch (err) {
    console.warn('FEN recebido do Chess.com inválido:', payload.fen, err);
  }
}

async function queryActiveChessComTab(forceAnalyze = false) {
  if (!chrome?.tabs?.query) return;
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    if (!tab || !tab.url || !tab.url.includes('chess.com')) {
      chesscomDotEl.className = 'dot dot-offline';
      chesscomStatusTextEl.textContent = 'Abra uma partida no Chess.com';
      return;
    }
    activeChessComTabId = tab.id;
    const response = await chrome.tabs.sendMessage(tab.id, { type: 'GET_CHESSCOM_STATE' });
    if (response?.ok && response.payload) {
      handleChessComPosition(response.payload, forceAnalyze);
    } else {
      chesscomDotEl.className = 'dot dot-offline';
      chesscomStatusTextEl.textContent = 'Tabuleiro não encontrado nesta página';
    }
  } catch {
    chesscomDotEl.className = 'dot dot-offline';
    chesscomStatusTextEl.textContent = 'Recarregue a aba do Chess.com';
  }
}

if (chrome?.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message, sender) => {
    if (message?.type === 'CHESSCOM_POSITION_UPDATE') {
      if (sender?.tab?.id) {
        activeChessComTabId = sender.tab.id;
      }
      handleChessComPosition(message.payload, false);
    }
  });
}

btnSyncChesscomEl.addEventListener('click', () => {
  queryActiveChessComTab(true);
});

chkChesscomArrowEl.addEventListener('change', () => {
  applySuggestedMoveFeedback(suggestedMoveUCI);
});

// Inicialização
renderBoard();
queryActiveChessComTab(true);
