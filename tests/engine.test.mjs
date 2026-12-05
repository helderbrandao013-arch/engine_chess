import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { ChessGame, INITIAL_FEN, moveToUCI } from '../engine/chess.js';
import { evaluateDetailed } from '../engine/eval.js';
import { findBestMove } from '../engine/search.js';
import { parseUciInfoLine, uciMoveToGameMove } from '../engine/stockfish-adapter.js';
import { buildFenFromChessComPieces } from '../engine/chesscom-parser.js';

const require = createRequire(import.meta.url);

function perft(game, depth) {
  if (depth === 0) return 1;
  const moves = game.generateLegalMoves();
  if (depth === 1) return moves.length;
  let nodes = 0;
  for (const move of moves) {
    game.makeMove(move);
    nodes += perft(game, depth - 1);
    game.undoMove();
  }
  return nodes;
}

test('Perft na posição inicial (profundidades 1, 2 e 3)', () => {
  const game = new ChessGame(INITIAL_FEN);
  assert.equal(perft(game, 1), 20);
  assert.equal(perft(game, 2), 400);
  assert.equal(perft(game, 3), 8902);
  assert.equal(game.toFEN(), INITIAL_FEN);
});

test('Perft na posição Kiwipete (testa roque, en passant, promoções e xeques)', () => {
  const kiwipete = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
  const game = new ChessGame(kiwipete);
  assert.equal(perft(game, 1), 48);
  assert.equal(perft(game, 2), 2039);
  assert.equal(game.toFEN(), kiwipete);
});

test('Detecta Xeque-Mate do Pastor (Fool\'s Mate)', () => {
  const game = new ChessGame('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3');
  assert.equal(game.getGameStatus(), 'checkmate');
});

test('Detecta Afogamento (Stalemate)', () => {
  const game = new ChessGame('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  assert.equal(game.getGameStatus(), 'stalemate');
});

test('Avaliação inicial é simétrica (0 cp)', () => {
  const game = new ChessGame(INITIAL_FEN);
  const evalInfo = evaluateDetailed(game);
  assert.equal(evalInfo.material, 0);
  assert.equal(evalInfo.positional, 0);
  assert.equal(evalInfo.total, 0);
});

test('Motor encontra Mate em 1 e Poda Alfa-Beta reduz nós visitados', () => {
  // Mate em 1 para as Brancas: Qh5xf7# ou Qa4-e8# etc. Aqui: Dama em f3 pode dar mate em f7
  const fen = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
  const game = new ChessGame(fen);

  const withAB = findBestMove(game, { depth: 2, useAlphaBeta: true, useQuiescence: false });
  const withoutAB = findBestMove(game, { depth: 2, useAlphaBeta: false, useQuiescence: false });

  assert.equal(moveToUCI(withAB.bestMove), 'h5f7');
  assert.equal(moveToUCI(withoutAB.bestMove), 'h5f7');
  assert.ok(withAB.stats.nodes < withoutAB.stats.nodes, 'Alfa-Beta deve visitar menos nós');
  assert.ok(withAB.stats.cutoffs > 0, 'Alfa-Beta deve realizar podas');
});

test('parseUciInfoLine extrai profundidade, pontuação, nós, NPS e PV', () => {
  const line = 'info depth 10 seldepth 14 multipv 1 score cp 35 nodes 12345 nps 450000 time 27 pv e2e4 e7e5 g1f3';
  const infoWhite = parseUciInfoLine(line, 'w');
  assert.equal(infoWhite.depth, 10);
  assert.equal(infoWhite.score, 35);
  assert.equal(infoWhite.nodes, 12345);
  assert.equal(infoWhite.nps, 450000);
  assert.equal(infoWhite.timeMs, 27);
  assert.deepEqual(infoWhite.pvUCI, ['e2e4', 'e7e5', 'g1f3']);

  const infoBlack = parseUciInfoLine('info depth 5 score mate 1 pv h4f2', 'b');
  assert.equal(infoBlack.mateIn, -1);
  assert.ok(infoBlack.score < -50000);
});

test('uciMoveToGameMove converte lance UCI em lance legal do tabuleiro', () => {
  const game = new ChessGame(INITIAL_FEN);
  const move = uciMoveToGameMove(game, 'e2e4');
  assert.ok(move);
  assert.equal(moveToUCI(move), 'e2e4');
});

test('Stockfish 19 WASM responde UCI e retorna bestmove legal', async () => {
  const initStockfish = require('../lib/stockfish/stockfish-19-lite-single.js');
  const sf = await initStockfish();

  const lines = [];
  let resolveBestmove;
  const bestmovePromise = new Promise((resolve) => {
    resolveBestmove = resolve;
  });

  sf.listener = (line) => {
    lines.push(line);
    if (line.startsWith('bestmove ')) {
      resolveBestmove(line);
    }
  };

  sf.processCommand('uci');
  sf.processCommand('isready');
  sf.processCommand(`position fen ${INITIAL_FEN}`);
  sf.processCommand('go depth 5');

  const bestmoveLine = await bestmovePromise;
  const bestUci = bestmoveLine.split(/\s+/)[1];
  const game = new ChessGame(INITIAL_FEN);
  const legalMove = uciMoveToGameMove(game, bestUci);

  assert.ok(lines.some((l) => l === 'uciok'), 'Stockfish deve responder uciok');
  assert.ok(lines.some((l) => l === 'readyok'), 'Stockfish deve responder readyok');
  assert.ok(legalMove, `Stockfish deve retornar um lance legal, recebeu: ${bestUci}`);
});

test('buildFenFromChessComPieces converte peças do DOM do Chess.com em FEN válido', () => {
  const pieces = [
    { type: 'br', square: '18' }, { type: 'bn', square: '28' }, { type: 'bb', square: '38' }, { type: 'bq', square: '48' },
    { type: 'bk', square: '58' }, { type: 'bb', square: '68' }, { type: 'bn', square: '78' }, { type: 'br', square: '88' },
    { type: 'bp', square: '17' }, { type: 'bp', square: '27' }, { type: 'bp', square: '37' }, { type: 'bp', square: '47' },
    { type: 'bp', square: '57' }, { type: 'bp', square: '67' }, { type: 'bp', square: '77' }, { type: 'bp', square: '87' },
    { type: 'wp', square: '12' }, { type: 'wp', square: '22' }, { type: 'wp', square: '32' }, { type: 'wp', square: '42' },
    { type: 'wp', square: '54' }, // e4 jogado!
    { type: 'wp', square: '62' }, { type: 'wp', square: '72' }, { type: 'wp', square: '82' },
    { type: 'wr', square: '11' }, { type: 'wn', square: '21' }, { type: 'wb', square: '31' }, { type: 'wq', square: '41' },
    { type: 'wk', square: '51' }, { type: 'wb', square: '61' }, { type: 'wn', square: '71' }, { type: 'wr', square: '81' },
  ];

  const fen = buildFenFromChessComPieces(pieces, { turn: 'b', fullmoveNumber: 1 });
  assert.equal(fen, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
});
