/**
 * engine/chess.js
 *
 * Representação do tabuleiro, regras do xadrez, geração de lances legais e suporte a FEN.
 * Projetado para fins didáticos: usa um tabuleiro 8x8 simples e código bem comentado.
 *
 * Convenção de peças:
 * - Brancas: 'P' (Peão), 'N' (Cavalo), 'B' (Bispo), 'R' (Torre), 'Q' (Dama), 'K' (Rei)
 * - Pretas:  'p', 'n', 'b', 'r', 'q', 'k'
 * - Vazio:   null
 *
 * Coordenadas:
 * - Linha (row): 0 (rank 8, topo) até 7 (rank 1, base)
 * - Coluna (col): 0 (arquivo 'a') até 7 (arquivo 'h')
 */

export const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const PIECE_UNICODE = {
  K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙',
  k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟',
};

const FILES = 'abcdefgh';

export function isWhitePiece(piece) {
  return piece !== null && piece === piece.toUpperCase();
}

export function pieceColor(piece) {
  if (!piece) return null;
  return isWhitePiece(piece) ? 'w' : 'b';
}

export function squareToAlgebraic(row, col) {
  return `${FILES[col]}${8 - row}`;
}

export function algebraicToSquare(sq) {
  const col = FILES.indexOf(sq[0]);
  const row = 8 - parseInt(sq[1], 10);
  return { row, col };
}

export function moveToUCI(move) {
  const from = squareToAlgebraic(move.fromRow, move.fromCol);
  const to = squareToAlgebraic(move.toRow, move.toCol);
  return `${from}${to}${move.promotion ? move.promotion.toLowerCase() : ''}`;
}

export class ChessGame {
  constructor(fen = INITIAL_FEN) {
    this.history = [];
    this.loadFEN(fen);
  }

  /**
   * Carrega uma posição a partir de uma string FEN.
   */
  loadFEN(fen) {
    const parts = fen.trim().split(/\s+/);
    if (parts.length < 4) {
      throw new Error('FEN inválido: campos insuficientes.');
    }

    const [placement, turn, castling, enPassant, halfmove = '0', fullmove = '1'] = parts;

    this.board = Array.from({ length: 8 }, () => Array(8).fill(null));
    const rows = placement.split('/');
    if (rows.length !== 8) {
      throw new Error('FEN inválido: deve ter 8 linhas.');
    }

    for (let r = 0; r < 8; r++) {
      let c = 0;
      for (const ch of rows[r]) {
        if (ch >= '1' && ch <= '8') {
          c += parseInt(ch, 10);
        } else {
          this.board[r][c] = ch;
          c++;
        }
      }
      if (c !== 8) {
        throw new Error(`FEN inválido na linha ${8 - r}.`);
      }
    }

    this.turn = turn === 'b' ? 'b' : 'w';
    this.castling = {
      K: castling.includes('K'),
      Q: castling.includes('Q'),
      k: castling.includes('k'),
      q: castling.includes('q'),
    };
    this.enPassant = enPassant === '-' ? null : algebraicToSquare(enPassant);
    this.halfmoveClock = parseInt(halfmove, 10) || 0;
    this.fullmoveNumber = parseInt(fullmove, 10) || 1;
    this.history = [];
  }

  /**
   * Exporta a posição atual como string FEN.
   */
  toFEN() {
    const rows = [];
    for (let r = 0; r < 8; r++) {
      let empty = 0;
      let rowStr = '';
      for (let c = 0; c < 8; c++) {
        const piece = this.board[r][c];
        if (!piece) {
          empty++;
        } else {
          if (empty > 0) {
            rowStr += empty;
            empty = 0;
          }
          rowStr += piece;
        }
      }
      if (empty > 0) rowStr += empty;
      rows.push(rowStr);
    }

    let castlingStr = '';
    if (this.castling.K) castlingStr += 'K';
    if (this.castling.Q) castlingStr += 'Q';
    if (this.castling.k) castlingStr += 'k';
    if (this.castling.q) castlingStr += 'q';
    if (!castlingStr) castlingStr = '-';

    const epStr = this.enPassant
      ? squareToAlgebraic(this.enPassant.row, this.enPassant.col)
      : '-';

    return `${rows.join('/')} ${this.turn} ${castlingStr} ${epStr} ${this.halfmoveClock} ${this.fullmoveNumber}`;
  }

  inBounds(r, c) {
    return r >= 0 && r < 8 && c >= 0 && c < 8;
  }

  /**
   * Encontra a posição do Rei da cor especificada.
   */
  findKing(color) {
    const king = color === 'w' ? 'K' : 'k';
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (this.board[r][c] === king) {
          return { row: r, col: c };
        }
      }
    }
    return null;
  }

  /**
   * Verifica se a casa (row, col) está sendo atacada pela cor `attackerColor`.
   */
  isSquareAttacked(row, col, attackerColor) {
    const isAttackerWhite = attackerColor === 'w';

    // 1. Ataque de Peões
    // Peões brancos atacam para cima (row - 1), então vêm de (row + 1)
    const pawnDir = isAttackerWhite ? 1 : -1;
    const enemyPawn = isAttackerWhite ? 'P' : 'p';
    for (const dc of [-1, 1]) {
      const pr = row + pawnDir;
      const pc = col + dc;
      if (this.inBounds(pr, pc) && this.board[pr][pc] === enemyPawn) {
        return true;
      }
    }

    // 2. Ataque de Cavalos
    const enemyKnight = isAttackerWhite ? 'N' : 'n';
    const knightMoves = [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ];
    for (const [dr, dc] of knightMoves) {
      const nr = row + dr;
      const nc = col + dc;
      if (this.inBounds(nr, nc) && this.board[nr][nc] === enemyKnight) {
        return true;
      }
    }

    // 3. Ataque de Rei (casas adjacentes)
    const enemyKing = isAttackerWhite ? 'K' : 'k';
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const kr = row + dr;
        const kc = col + dc;
        if (this.inBounds(kr, kc) && this.board[kr][kc] === enemyKing) {
          return true;
        }
      }
    }

    // 4. Ataques em linha reta (Torre / Dama)
    const enemyRook = isAttackerWhite ? 'R' : 'r';
    const enemyQueen = isAttackerWhite ? 'Q' : 'q';
    const straightDirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [dr, dc] of straightDirs) {
      let r = row + dr;
      let c = col + dc;
      while (this.inBounds(r, c)) {
        const piece = this.board[r][c];
        if (piece) {
          if (piece === enemyRook || piece === enemyQueen) return true;
          break;
        }
        r += dr;
        c += dc;
      }
    }

    // 5. Ataques em diagonal (Bispo / Dama)
    const enemyBishop = isAttackerWhite ? 'B' : 'b';
    const diagDirs = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
    for (const [dr, dc] of diagDirs) {
      let r = row + dr;
      let c = col + dc;
      while (this.inBounds(r, c)) {
        const piece = this.board[r][c];
        if (piece) {
          if (piece === enemyBishop || piece === enemyQueen) return true;
          break;
        }
        r += dr;
        c += dc;
      }
    }

    return false;
  }

  /**
   * Verifica se o Rei da cor especificada está em xeque.
   */
  isInCheck(color = this.turn) {
    const kingPos = this.findKing(color);
    if (!kingPos) return false;
    const enemy = color === 'w' ? 'b' : 'w';
    return this.isSquareAttacked(kingPos.row, kingPos.col, enemy);
  }

  /**
   * Gera todos os lances pseudo-legais (ainda sem filtrar se deixam o próprio Rei em xeque).
   */
  generatePseudoLegalMoves() {
    const moves = [];
    const color = this.turn;
    const isWhite = color === 'w';

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = this.board[r][c];
        if (!piece || pieceColor(piece) !== color) continue;

        const type = piece.toUpperCase();

        if (type === 'P') {
          this._generatePawnMoves(r, c, isWhite, moves);
        } else if (type === 'N') {
          this._generateKnightMoves(r, c, color, moves);
        } else if (type === 'B') {
          this._generateSlidingMoves(r, c, color, [[-1, -1], [-1, 1], [1, -1], [1, 1]], moves);
        } else if (type === 'R') {
          this._generateSlidingMoves(r, c, color, [[-1, 0], [1, 0], [0, -1], [0, 1]], moves);
        } else if (type === 'Q') {
          this._generateSlidingMoves(
            r, c, color,
            [[-1, -1], [-1, 1], [1, -1], [1, 1], [-1, 0], [1, 0], [0, -1], [0, 1]],
            moves
          );
        } else if (type === 'K') {
          this._generateKingMoves(r, c, color, moves);
        }
      }
    }

    return moves;
  }

  _generatePawnMoves(r, c, isWhite, moves) {
    const dir = isWhite ? -1 : 1;
    const startRow = isWhite ? 6 : 1;
    const promoRow = isWhite ? 0 : 7;
    const promoPieces = isWhite ? ['Q', 'R', 'B', 'N'] : ['q', 'r', 'b', 'n'];
    const piece = this.board[r][c];

    // Avanço simples
    const oneStep = r + dir;
    if (this.inBounds(oneStep, c) && !this.board[oneStep][c]) {
      if (oneStep === promoRow) {
        for (const promo of promoPieces) {
          moves.push({ fromRow: r, fromCol: c, toRow: oneStep, toCol: c, piece, captured: null, promotion: promo });
        }
      } else {
        moves.push({ fromRow: r, fromCol: c, toRow: oneStep, toCol: c, piece, captured: null });
        // Avanço duplo da casa inicial
        const twoStep = r + 2 * dir;
        if (r === startRow && !this.board[twoStep][c]) {
          moves.push({ fromRow: r, fromCol: c, toRow: twoStep, toCol: c, piece, captured: null, isDoublePush: true });
        }
      }
    }

    // Capturas diagonais e En Passant
    for (const dc of [-1, 1]) {
      const nc = c + dc;
      if (!this.inBounds(oneStep, nc)) continue;

      const target = this.board[oneStep][nc];
      if (target && pieceColor(target) !== (isWhite ? 'w' : 'b')) {
        if (oneStep === promoRow) {
          for (const promo of promoPieces) {
            moves.push({ fromRow: r, fromCol: c, toRow: oneStep, toCol: nc, piece, captured: target, promotion: promo });
          }
        } else {
          moves.push({ fromRow: r, fromCol: c, toRow: oneStep, toCol: nc, piece, captured: target });
        }
      } else if (
        this.enPassant &&
        this.enPassant.row === oneStep &&
        this.enPassant.col === nc
      ) {
        const epCaptured = this.board[r][nc];
        moves.push({
          fromRow: r,
          fromCol: c,
          toRow: oneStep,
          toCol: nc,
          piece,
          captured: epCaptured,
          isEnPassant: true,
        });
      }
    }
  }

  _generateKnightMoves(r, c, color, moves) {
    const piece = this.board[r][c];
    const offsets = [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ];
    for (const [dr, dc] of offsets) {
      const nr = r + dr;
      const nc = c + dc;
      if (!this.inBounds(nr, nc)) continue;
      const target = this.board[nr][nc];
      if (!target || pieceColor(target) !== color) {
        moves.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc, piece, captured: target });
      }
    }
  }

  _generateSlidingMoves(r, c, color, dirs, moves) {
    const piece = this.board[r][c];
    for (const [dr, dc] of dirs) {
      let nr = r + dr;
      let nc = c + dc;
      while (this.inBounds(nr, nc)) {
        const target = this.board[nr][nc];
        if (!target) {
          moves.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc, piece, captured: null });
        } else {
          if (pieceColor(target) !== color) {
            moves.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc, piece, captured: target });
          }
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
  }

  _generateKingMoves(r, c, color, moves) {
    const piece = this.board[r][c];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (!this.inBounds(nr, nc)) continue;
        const target = this.board[nr][nc];
        if (!target || pieceColor(target) !== color) {
          moves.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc, piece, captured: target });
        }
      }
    }

    // Roque (Castling)
    const enemy = color === 'w' ? 'b' : 'w';
    const homeRow = color === 'w' ? 7 : 0;
    if (r === homeRow && c === 4 && !this.isSquareAttacked(homeRow, 4, enemy)) {
      // Roque curto (ala do Rei)
      const canKingSide = color === 'w' ? this.castling.K : this.castling.k;
      if (
        canKingSide &&
        !this.board[homeRow][5] &&
        !this.board[homeRow][6] &&
        this.board[homeRow][7] === (color === 'w' ? 'R' : 'r') &&
        !this.isSquareAttacked(homeRow, 5, enemy) &&
        !this.isSquareAttacked(homeRow, 6, enemy)
      ) {
        moves.push({
          fromRow: homeRow,
          fromCol: 4,
          toRow: homeRow,
          toCol: 6,
          piece,
          captured: null,
          isCastle: 'K',
        });
      }

      // Roque longo (ala da Dama)
      const canQueenSide = color === 'w' ? this.castling.Q : this.castling.q;
      if (
        canQueenSide &&
        !this.board[homeRow][3] &&
        !this.board[homeRow][2] &&
        !this.board[homeRow][1] &&
        this.board[homeRow][0] === (color === 'w' ? 'R' : 'r') &&
        !this.isSquareAttacked(homeRow, 3, enemy) &&
        !this.isSquareAttacked(homeRow, 2, enemy)
      ) {
        moves.push({
          fromRow: homeRow,
          fromCol: 4,
          toRow: homeRow,
          toCol: 2,
          piece,
          captured: null,
          isCastle: 'Q',
        });
      }
    }
  }

  /**
   * Executa um lance no tabuleiro e salva o estado anterior na pilha `history` para poder desfazer.
   */
  makeMove(move) {
    // Salva snapshot para undoMove
    this.history.push({
      move,
      castling: { ...this.castling },
      enPassant: this.enPassant ? { ...this.enPassant } : null,
      halfmoveClock: this.halfmoveClock,
      fullmoveNumber: this.fullmoveNumber,
      turn: this.turn,
    });

    const { fromRow, fromCol, toRow, toCol, piece, captured, promotion, isEnPassant, isCastle, isDoublePush } = move;

    // Move a peça principal (ou promove)
    this.board[toRow][toCol] = promotion || piece;
    this.board[fromRow][fromCol] = null;

    // Captura En Passant remove o peão da linha de origem
    if (isEnPassant) {
      this.board[fromRow][toCol] = null;
    }

    // Roque move a Torre correspondente
    if (isCastle === 'K') {
      this.board[fromRow][5] = this.board[fromRow][7];
      this.board[fromRow][7] = null;
    } else if (isCastle === 'Q') {
      this.board[fromRow][3] = this.board[fromRow][0];
      this.board[fromRow][0] = null;
    }

    // Atualiza direitos de roque
    if (piece === 'K') {
      this.castling.K = false;
      this.castling.Q = false;
    } else if (piece === 'k') {
      this.castling.k = false;
      this.castling.q = false;
    }

    if (fromRow === 7 && fromCol === 7) this.castling.K = false;
    if (fromRow === 7 && fromCol === 0) this.castling.Q = false;
    if (fromRow === 0 && fromCol === 7) this.castling.k = false;
    if (fromRow === 0 && fromCol === 0) this.castling.q = false;

    if (toRow === 7 && toCol === 7) this.castling.K = false;
    if (toRow === 7 && toCol === 0) this.castling.Q = false;
    if (toRow === 0 && toCol === 7) this.castling.k = false;
    if (toRow === 0 && toCol === 0) this.castling.q = false;

    // Atualiza casa de En Passant
    if (isDoublePush) {
      this.enPassant = { row: (fromRow + toRow) / 2, col: fromCol };
    } else {
      this.enPassant = null;
    }

    // Atualiza relógio de 50 lances
    if (piece.toUpperCase() === 'P' || captured) {
      this.halfmoveClock = 0;
    } else {
      this.halfmoveClock++;
    }

    if (this.turn === 'b') {
      this.fullmoveNumber++;
    }
    this.turn = this.turn === 'w' ? 'b' : 'w';
  }

  /**
   * Desfaz o último lance executado.
   */
  undoMove() {
    if (this.history.length === 0) return null;

    const state = this.history.pop();
    const { move } = state;
    const { fromRow, fromCol, toRow, toCol, piece, captured, isEnPassant, isCastle } = move;

    this.turn = state.turn;
    this.castling = state.castling;
    this.enPassant = state.enPassant;
    this.halfmoveClock = state.halfmoveClock;
    this.fullmoveNumber = state.fullmoveNumber;

    // Restaura peça original (desfazendo promoção se houver)
    this.board[fromRow][fromCol] = piece;

    if (isEnPassant) {
      this.board[toRow][toCol] = null;
      this.board[fromRow][toCol] = captured;
    } else {
      this.board[toRow][toCol] = captured;
    }

    if (isCastle === 'K') {
      this.board[fromRow][7] = this.board[fromRow][5];
      this.board[fromRow][5] = null;
    } else if (isCastle === 'Q') {
      this.board[fromRow][0] = this.board[fromRow][3];
      this.board[fromRow][3] = null;
    }

    return move;
  }

  /**
   * Gera todos os lances estritamente legais (filtrando os que deixam o próprio Rei em xeque).
   */
  generateLegalMoves() {
    const pseudo = this.generatePseudoLegalMoves();
    const legal = [];
    const moverColor = this.turn;

    for (const move of pseudo) {
      this.makeMove(move);
      if (!this.isInCheck(moverColor)) {
        legal.push(move);
      }
      this.undoMove();
    }

    return legal;
  }

  /**
   * Retorna o status atual do jogo:
   * 'playing', 'check', 'checkmate', 'stalemate', 'draw_50', 'draw_material'
   */
  getGameStatus() {
    const legalMoves = this.generateLegalMoves();
    const inCheck = this.isInCheck(this.turn);

    if (legalMoves.length === 0) {
      return inCheck ? 'checkmate' : 'stalemate';
    }
    if (this.halfmoveClock >= 100) {
      return 'draw_50';
    }
    if (this.hasInsufficientMaterial()) {
      return 'draw_material';
    }
    return inCheck ? 'check' : 'playing';
  }

  /**
   * Verifica casos básicos de material insuficiente (K vs K, K+N vs K, K+B vs K).
   */
  hasInsufficientMaterial() {
    const pieces = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = this.board[r][c];
        if (p && p.toUpperCase() !== 'K') {
          pieces.push(p.toUpperCase());
        }
      }
    }
    if (pieces.length === 0) return true;
    if (pieces.length === 1 && (pieces[0] === 'N' || pieces[0] === 'B')) return true;
    return false;
  }
}
