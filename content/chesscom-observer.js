/**
 * content/chesscom-observer.js
 *
 * Content Script injetado no Chess.com para:
 * 1. Ler o tabuleiro atual (peças, casas, orientação, último lance e vez de jogar).
 * 2. Enviar a posição (FEN) em tempo real para o Side Panel / Popup da extensão.
 * 3. Desenhar uma seta didática no tabuleiro indicando o próximo lance sugerido.
 */

(function () {
  const PIECE_CODE_MAP = {
    wp: 'P', wn: 'N', wb: 'B', wr: 'R', wq: 'Q', wk: 'K',
    bp: 'p', bn: 'n', bb: 'b', br: 'r', bq: 'q', bk: 'k',
  };

  let lastSentSignature = '';
  let debounceTimer = null;

  function findBoardElement() {
    return (
      document.querySelector('wc-chess-board') ||
      document.querySelector('chess-board') ||
      document.querySelector('.board')
    );
  }

  function extractMoveListInfo() {
    // Seletores comuns no Chess.com para a lista de lances (partidas, análise, bots, puzzles)
    const moveNodes = document.querySelectorAll(
      'wc-simple-move-list .node, .move-list .node, [data-cy="move-list"] .node, .play-controller-movesList .node'
    );

    const plyCount = moveNodes.length;
    const lastNode = plyCount > 0 ? moveNodes[plyCount - 1] : null;
    const lastMoveSan = lastNode ? lastNode.textContent.trim().replace(/\s+/g, ' ') : '';

    return {
      plyCount,
      turn: plyCount % 2 === 0 ? 'w' : 'b',
      fullmoveNumber: Math.floor(plyCount / 2) + 1,
      lastMoveSan,
    };
  }

  function extractHighlightedSquares(boardEl) {
    const highlights = [];
    const els = boardEl.querySelectorAll('.highlight');
    els.forEach((el) => {
      for (const cls of el.classList) {
        const match = /^square-(\d)(\d)$/.exec(cls);
        if (match) {
          const file = 'abcdefgh'[parseInt(match[1], 10) - 1];
          const rank = match[2];
          if (file) highlights.push(`${file}${rank}`);
        }
      }
    });
    return highlights;
  }

  function readBoardState() {
    const boardEl = findBoardElement();
    if (!boardEl) return null;

    const board = Array.from({ length: 8 }, () => Array(8).fill(null));
    const pieceEls = boardEl.querySelectorAll('.piece');
    let pieceCount = 0;

    pieceEls.forEach((el) => {
      let pieceType = null;
      let squareCode = null;

      for (const cls of el.classList) {
        if (PIECE_CODE_MAP[cls]) {
          pieceType = PIECE_CODE_MAP[cls];
        } else if (/^square-\d\d$/.test(cls)) {
          squareCode = cls.slice(7);
        }
      }

      if (pieceType && squareCode) {
        const file = parseInt(squareCode[0], 10);
        const rank = parseInt(squareCode[1], 10);
        if (file >= 1 && file <= 8 && rank >= 1 && rank <= 8) {
          board[8 - rank][file - 1] = pieceType;
          pieceCount++;
        }
      }
    });

    if (pieceCount === 0) return null;

    const moveInfo = extractMoveListInfo();
    const flipped = boardEl.classList.contains('flipped');
    const highlights = extractHighlightedSquares(boardEl);

    // Se há exatamente 2 casas destacadas e o lance pertence ao último que jogou,
    // podemos confirmar quem acabou de jogar olhando a cor da peça na casa destacada.
    let turn = moveInfo.turn;
    if (moveInfo.plyCount === 0 && highlights.length >= 2) {
      // Caso a lista de lances não seja encontrada (ex: alguns modos de puzzle)
      for (const sq of highlights) {
        const col = 'abcdefgh'.indexOf(sq[0]);
        const row = 8 - parseInt(sq[1], 10);
        const p = board[row]?.[col];
        if (p) {
          const movedByWhite = p === p.toUpperCase();
          turn = movedByWhite ? 'b' : 'w';
          break;
        }
      }
    }

    const rows = [];
    for (let r = 0; r < 8; r++) {
      let empty = 0;
      let rowStr = '';
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (!p) {
          empty++;
        } else {
          if (empty > 0) {
            rowStr += empty;
            empty = 0;
          }
          rowStr += p;
        }
      }
      if (empty > 0) rowStr += empty;
      rows.push(rowStr);
    }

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

    const fen = `${rows.join('/')} ${turn} ${castling} - 0 ${moveInfo.fullmoveNumber}`;

    return {
      fen,
      turn,
      flipped,
      plyCount: moveInfo.plyCount,
      lastMoveSan: moveInfo.lastMoveSan,
      highlights,
      url: window.location.href,
    };
  }

  function clearSuggestedArrow() {
    const existing = document.getElementById('didactic-chess-arrow-overlay');
    if (existing) existing.remove();
  }

  function drawSuggestedArrow(uciMove) {
    clearSuggestedArrow();
    if (!uciMove || uciMove.length < 4) return;

    const boardEl = findBoardElement();
    if (!boardEl) return;

    const flipped = boardEl.classList.contains('flipped');
    const files = 'abcdefgh';

    const fromCol = files.indexOf(uciMove[0]);
    const fromRank = parseInt(uciMove[1], 10);
    const toCol = files.indexOf(uciMove[2]);
    const toRank = parseInt(uciMove[3], 10);

    if (fromCol < 0 || toCol < 0 || isNaN(fromRank) || isNaN(toRank)) return;

    const toSvgCoord = (col, rank) => {
      const xIdx = flipped ? 7 - col : col;
      const yIdx = flipped ? rank - 1 : 8 - rank;
      return {
        x: xIdx * 100 + 50,
        y: yIdx * 100 + 50,
      };
    };

    const start = toSvgCoord(fromCol, fromRank);
    const end = toSvgCoord(toCol, toRank);

    // Encurta levemente a ponta da seta para não cobrir o centro da peça
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy) || 1;
    const endX = end.x - (dx / len) * 18;
    const endY = end.y - (dy / len) * 18;

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.id = 'didactic-chess-arrow-overlay';
    svg.setAttribute('viewBox', '0 0 800 800');
    svg.style.position = 'absolute';
    svg.style.inset = '0';
    svg.style.width = '100%';
    svg.style.height = '100%';
    svg.style.pointerEvents = 'none';
    svg.style.zIndex = '9999';

    const defs = document.createElementNS(svgNS, 'defs');
    const marker = document.createElementNS(svgNS, 'marker');
    marker.setAttribute('id', 'didactic-arrowhead');
    marker.setAttribute('markerWidth', '4');
    marker.setAttribute('markerHeight', '4');
    marker.setAttribute('refX', '2.5');
    marker.setAttribute('refY', '2');
    marker.setAttribute('orient', 'auto');

    const polygon = document.createElementNS(svgNS, 'polygon');
    polygon.setAttribute('points', '0 0, 4 2, 0 4');
    polygon.setAttribute('fill', 'rgba(79, 140, 255, 0.9)');
    marker.appendChild(polygon);
    defs.appendChild(marker);
    svg.appendChild(defs);

    const line = document.createElementNS(svgNS, 'line');
    line.setAttribute('x1', String(start.x));
    line.setAttribute('y1', String(start.y));
    line.setAttribute('x2', String(endX));
    line.setAttribute('y2', String(endY));
    line.setAttribute('stroke', 'rgba(79, 140, 255, 0.85)');
    line.setAttribute('stroke-width', '16');
    line.setAttribute('stroke-linecap', 'round');
    line.setAttribute('marker-end', 'url(#didactic-arrowhead)');
    svg.appendChild(line);

    const computedPos = window.getComputedStyle(boardEl).position;
    if (computedPos === 'static') {
      boardEl.style.position = 'relative';
    }
    boardEl.appendChild(svg);
  }

  function broadcastState(force = false) {
    const state = readBoardState();
    if (!state) return;

    const signature = `${state.fen}|${state.flipped}|${state.lastMoveSan}`;
    if (!force && signature === lastSentSignature) return;
    lastSentSignature = signature;

    // Quando a posição muda no Chess.com, limpa a seta antiga até chegar a nova sugestão
    clearSuggestedArrow();

    chrome.runtime.sendMessage({
      type: 'CHESSCOM_POSITION_UPDATE',
      payload: state,
    }).catch(() => {});
  }

  function scheduleBroadcast() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => broadcastState(false), 150);
  }

  // Ouve pedidos diretos do Side Panel / Popup
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === 'GET_CHESSCOM_STATE') {
      const state = readBoardState();
      sendResponse({ ok: Boolean(state), payload: state });
      return true;
    }
    if (message?.type === 'SHOW_SUGGESTED_MOVE') {
      drawSuggestedArrow(message.uciMove);
      sendResponse({ ok: true });
      return true;
    }
    if (message?.type === 'CLEAR_SUGGESTED_MOVE') {
      clearSuggestedArrow();
      sendResponse({ ok: true });
      return true;
    }
    return false;
  });

  // Observa mudanças no DOM do Chess.com
  const observer = new MutationObserver(() => {
    scheduleBroadcast();
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
  });

  // Envia estado inicial caso já exista um tabuleiro na página
  setTimeout(() => broadcastState(true), 600);
})();
