/**
 * engine/search.js
 *
 * Algoritmo de busca do motor de xadrez (Negamax + Poda Alfa-Beta + Quiescência + Ordenação MVV-LVA).
 *
 * Projetado para fins didáticos:
 * - Permite ativar/desativar a Poda Alfa-Beta para comparar o número de nós visitados!
 * - Coleta estatísticas detalhadas: nós avaliados, podas realizadas, tempo e linha principal (PV).
 */

import { moveToUCI } from './chess.js';
import { evaluateForSideToMove, PIECE_VALUES } from './eval.js';

const INF = 1_000_000;
const MATE_SCORE = 900_000;

/**
 * Pontua um lance para ordenação (Move Ordering).
 * Lances melhores primeiro aumentam drasticamente as podas Alfa-Beta.
 * Usa MVV-LVA (Most Valuable Victim - Least Valuable Attacker).
 */
function scoreMoveForOrdering(move) {
  let score = 0;
  if (move.captured) {
    const victimVal = PIECE_VALUES[move.captured.toUpperCase()] || 100;
    const attackerVal = PIECE_VALUES[move.piece.toUpperCase()] || 100;
    score += 10_000 + victimVal * 10 - attackerVal;
  }
  if (move.promotion) {
    score += 9_000 + (PIECE_VALUES[move.promotion.toUpperCase()] || 0);
  }
  if (move.isCastle) {
    score += 500;
  }
  return score;
}

function orderMoves(moves) {
  return moves.sort((a, b) => scoreMoveForOrdering(b) - scoreMoveForOrdering(a));
}

/**
 * Encontra o melhor lance para a posição atual.
 *
 * @param {ChessGame} game
 * @param {Object} options
 * @param {number} options.depth - Profundidade máxima de busca (ex: 1 a 4)
 * @param {boolean} options.useAlphaBeta - Se true, aplica Poda Alfa-Beta; se false, usa Negamax puro
 * @param {boolean} options.useQuiescence - Se true, estende capturas nas folhas para evitar efeito horizonte
 */
export function findBestMove(game, options = {}) {
  const {
    depth = 3,
    useAlphaBeta = true,
    useQuiescence = true,
  } = options;

  const stats = {
    nodes: 0,
    qNodes: 0,
    cutoffs: 0,
    depth,
    useAlphaBeta,
    useQuiescence,
    timeMs: 0,
  };

  const startTime = performance.now();
  const result = negamax(game, depth, -INF, INF, 0, stats, useAlphaBeta, useQuiescence);
  stats.timeMs = Math.round(performance.now() - startTime);

  // Converte a pontuação de volta para a perspectiva das Brancas (+ = Brancas, - = Pretas)
  const whitePerspectiveScore = game.turn === 'w' ? result.score : -result.score;

  return {
    bestMove: result.pv[0] || null,
    pv: result.pv,
    pvUCI: result.pv.map(moveToUCI),
    score: whitePerspectiveScore,
    stats,
  };
}

/**
 * Busca Negamax com Poda Alfa-Beta opcional.
 * Negamax simplifica o Minimax usando a propriedade: max(a, b) = -min(-a, -b).
 */
function negamax(game, depth, alpha, beta, ply, stats, useAlphaBeta, useQuiescence) {
  stats.nodes++;

  const legalMoves = game.generateLegalMoves();

  // Nó terminal: Xeque-mate ou Afogamento (Empate)
  if (legalMoves.length === 0) {
    if (game.isInCheck(game.turn)) {
      // Prefere mates mais rápidos (subtrai `ply`)
      return { score: -(MATE_SCORE - ply), pv: [] };
    }
    return { score: 0, pv: [] };
  }

  // Regra dos 50 lances
  if (game.halfmoveClock >= 100) {
    return { score: 0, pv: [] };
  }

  // Folha da árvore de busca
  if (depth <= 0) {
    if (useQuiescence && useAlphaBeta) {
      const qScore = quiescence(game, alpha, beta, stats, 4);
      return { score: qScore, pv: [] };
    }
    return { score: evaluateForSideToMove(game), pv: [] };
  }

  // Ordenação ajuda muito quando Alfa-Beta está ativo
  const ordered = useAlphaBeta ? orderMoves(legalMoves) : legalMoves;

  let bestScore = -INF;
  let bestPV = [];

  for (const move of ordered) {
    game.makeMove(move);
    const child = negamax(
      game,
      depth - 1,
      -beta,
      -alpha,
      ply + 1,
      stats,
      useAlphaBeta,
      useQuiescence
    );
    game.undoMove();

    const score = -child.score;

    if (score > bestScore) {
      bestScore = score;
      bestPV = [move, ...child.pv];
    }

    if (useAlphaBeta) {
      if (score > alpha) {
        alpha = score;
      }
      // Poda Beta (Beta Cutoff): o oponente nunca deixará chegarmos aqui!
      if (alpha >= beta) {
        stats.cutoffs++;
        break;
      }
    }
  }

  return { score: bestScore, pv: bestPV };
}

/**
 * Busca de Quiescência: continua analisando apenas capturas até a posição ficar "calma".
 * Evita o "efeito horizonte" (ex: capturar um peão protegido na última profundidade).
 */
function quiescence(game, alpha, beta, stats, maxQDepth) {
  stats.qNodes++;
  stats.nodes++;

  const standPat = evaluateForSideToMove(game);
  if (maxQDepth <= 0) return standPat;

  if (standPat >= beta) {
    stats.cutoffs++;
    return beta;
  }
  if (alpha < standPat) {
    alpha = standPat;
  }

  const captures = orderMoves(
    game.generateLegalMoves().filter((m) => m.captured !== null || m.promotion)
  );

  for (const move of captures) {
    game.makeMove(move);
    const score = -quiescence(game, -beta, -alpha, stats, maxQDepth - 1);
    game.undoMove();

    if (score >= beta) {
      stats.cutoffs++;
      return beta;
    }
    if (score > alpha) {
      alpha = score;
    }
  }

  return alpha;
}
