/**
 * engine/stockfish-adapter.js
 *
 * Adaptador UCI (Universal Chess Interface) para rodar o Stockfish 19 (WASM)
 * dentro de um Web Worker na extensão do Chrome.
 */

import { moveToUCI } from './chess.js';

const MATE_SCORE = 900_000;

/**
 * Converte um lance em notação UCI (ex: "e2e4", "e7e8q") para o objeto de lance legal do ChessGame.
 */
export function uciMoveToGameMove(game, uci) {
  if (!uci || uci === '(none)') return null;
  const legalMoves = game.generateLegalMoves();
  return legalMoves.find((m) => moveToUCI(m) === uci) || null;
}

/**
 * Faz o parse de uma linha "info ..." retornada pelo Stockfish via UCI.
 * Converte a pontuação para a perspectiva das Brancas (+ = Brancas, - = Pretas).
 */
export function parseUciInfoLine(line, turn = 'w') {
  if (!line || !line.startsWith('info ')) return null;

  const tokens = line.trim().split(/\s+/);
  const info = {};

  for (let i = 1; i < tokens.length; i++) {
    const key = tokens[i];
    if (key === 'depth' && tokens[i + 1]) {
      info.depth = parseInt(tokens[++i], 10);
    } else if (key === 'seldepth' && tokens[i + 1]) {
      info.seldepth = parseInt(tokens[++i], 10);
    } else if (key === 'nodes' && tokens[i + 1]) {
      info.nodes = parseInt(tokens[++i], 10);
    } else if (key === 'nps' && tokens[i + 1]) {
      info.nps = parseInt(tokens[++i], 10);
    } else if (key === 'time' && tokens[i + 1]) {
      info.timeMs = parseInt(tokens[++i], 10);
    } else if (key === 'score' && tokens[i + 1] && tokens[i + 2]) {
      const scoreType = tokens[++i];
      const rawVal = parseInt(tokens[++i], 10);
      const sign = turn === 'w' ? 1 : -1;
      if (scoreType === 'cp') {
        info.score = rawVal * sign;
        info.mateIn = null;
      } else if (scoreType === 'mate') {
        info.mateIn = rawVal * sign;
        info.score = (rawVal >= 0 ? MATE_SCORE - Math.abs(rawVal) : -(MATE_SCORE - Math.abs(rawVal))) * sign;
      }
    } else if (key === 'pv') {
      info.pvUCI = tokens.slice(i + 1);
      break;
    }
  }

  return info;
}

export class StockfishEngine {
  constructor(workerPath = './lib/stockfish/stockfish-19-lite-single.js') {
    this.workerPath = workerPath;
    this.worker = null;
    this.readyPromise = null;
    this.isReady = false;
    this._activeSearch = null;
  }

  async init() {
    if (this.isReady && this.worker) return;
    if (this.readyPromise) return this.readyPromise;

    this.readyPromise = new Promise((resolve, reject) => {
      try {
        this.worker = new Worker(this.workerPath);
      } catch (err) {
        reject(new Error(`Falha ao iniciar Worker do Stockfish: ${err.message}`));
        return;
      }

      const onInitMessage = (event) => {
        const line = String(event.data || '').trim();
        if (this._activeSearch?.onUciLog) {
          this._activeSearch.onUciLog(`← ${line}`);
        }
        if (line === 'readyok') {
          this.isReady = true;
          this.worker.removeEventListener('message', onInitMessage);
          this.worker.addEventListener('message', (e) => this._handleMessage(e));
          resolve();
        }
      };

      this.worker.addEventListener('message', onInitMessage);
      this.worker.addEventListener('error', (err) => {
        reject(new Error(`Erro no Worker do Stockfish: ${err.message || 'desconhecido'}`));
      });

      this.worker.postMessage('uci');
      this.worker.postMessage('isready');
    });

    return this.readyPromise;
  }

  _send(cmd) {
    if (!this.worker) return;
    if (this._activeSearch?.onUciLog) {
      this._activeSearch.onUciLog(`→ ${cmd}`);
    }
    this.worker.postMessage(cmd);
  }

  _handleMessage(event) {
    const line = String(event.data || '').trim();
    if (!line || !this._activeSearch) return;

    const search = this._activeSearch;
    if (search.onUciLog) {
      search.onUciLog(`← ${line}`);
    }

    if (line.startsWith('info ')) {
      const parsed = parseUciInfoLine(line, search.turn);
      if (parsed && parsed.score !== undefined) {
        search.lastInfo = { ...search.lastInfo, ...parsed };
        if (search.onInfo) {
          search.onInfo(search.lastInfo);
        }
      }
    } else if (line.startsWith('bestmove ')) {
      const parts = line.split(/\s+/);
      const bestMoveUCI = parts[1] || null;
      this._activeSearch = null;

      search.resolve({
        bestMoveUCI,
        score: search.lastInfo.score ?? 0,
        mateIn: search.lastInfo.mateIn ?? null,
        pvUCI: search.lastInfo.pvUCI || (bestMoveUCI ? [bestMoveUCI] : []),
        stats: {
          nodes: search.lastInfo.nodes ?? 0,
          nps: search.lastInfo.nps ?? 0,
          timeMs: search.lastInfo.timeMs ?? 0,
          depth: search.lastInfo.depth ?? search.depth,
        },
      });
    }
  }

  /**
   * Executa uma busca UCI para a posição FEN informada.
   */
  async analyze(fen, turn, options = {}) {
    await this.init();

    const {
      depth = 10,
      skillLevel = 20,
      onInfo = null,
      onUciLog = null,
    } = options;

    if (this._activeSearch) {
      this._send('stop');
    }

    return new Promise((resolve) => {
      this._activeSearch = {
        turn,
        depth,
        onInfo,
        onUciLog,
        lastInfo: {},
        resolve,
      };

      this._send(`setoption name Skill Level value ${skillLevel}`);
      this._send(`position fen ${fen}`);
      this._send(`go depth ${depth}`);
    });
  }

  stop() {
    if (this.worker && this._activeSearch) {
      this._send('stop');
    }
  }

  terminate() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
      this.isReady = false;
      this.readyPromise = null;
    }
  }
}
