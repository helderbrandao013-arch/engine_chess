/**
 * engine/chesscom-parser.js
 *
 * Converte peças e metadados lidos do DOM do Chess.com em uma string FEN válida.
 * Formato das peças no Chess.com:
 * - tipo: 'wp', 'wn', 'wb', 'wr', 'wq', 'wk', 'bp', 'bn', 'bb', 'br', 'bq', 'bk'
 * - casa: 'square-XY' onde X = 1..8 (coluna a..h) e Y = 1..8 (linha 1..8)
 */

const PIECE_CODE_MAP = {
  wp: 'P', wn: 'N', wb: 'B', wr: 'R', wq: 'Q', wk: 'K',
  bp: 'p', bn: 'n', bb: 'b', br: 'r', bq: 'q', bk: 'k',
};

/**
 * Converte lista de peças [{ type: 'wp', square: '52' }, ...] para FEN.
 */
export function buildFenFromChessComPieces(pieces, options = {}) {
  const { turn = 'w', fullmoveNumber = 1 } = options;
  const board = Array.from({ length: 8 }, () => Array(8).fill(null));

  for (const item of pieces) {
    const fenPiece = PIECE_CODE_MAP[item.type];
    if (!fenPiece || !item.square || item.square.length !== 2) continue;

    const file = parseInt(item.square[0], 10); // 1..8 -> a..h
    const rank = parseInt(item.square[1], 10); // 1..8 -> 1..8
    if (file < 1 || file > 8 || rank < 1 || rank > 8) continue;

    const row = 8 - rank;
    const col = file - 1;
    board[row][col] = fenPiece;
  }

  const rows = [];
  for (let r = 0; r < 8; r++) {
    let empty = 0;
    let rowStr = '';
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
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

  // Infere direitos de roque a partir da posição atual de Reis e Torres
  let castling = '';
  if (board[7][4] === 'K') {
    if (board[7][7] === 'R') castling += 'K';
    if (board[7][0] === 'R') castling += 'Q';
  }
  if (board[0][4] === 'k') {
    if (board[0][7] === 'r') castling += 'k';
    if (board[0][0] === 'r') castling += 'q';
  }
  if (!castling) castling = '-';

  return `${rows.join('/')} ${turn} ${castling} - 0 ${fullmoveNumber}`;
}
