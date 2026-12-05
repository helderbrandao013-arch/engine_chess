# Chess Engine Didático (Extensão Chrome)

Um motor de xadrez completo construído em JavaScript puro, sem dependências externas, empacotado como extensão do Google Chrome (Manifest V3) para estudar como motores de xadrez funcionam por dentro.

## Estrutura do Projeto

- `content/chesscom-observer.js` + `engine/chesscom-parser.js`: Observa o tabuleiro do **Chess.com** em tempo real (`MutationObserver`), lê o último lance, gera o FEN e desenha uma seta SVG com o próximo lance sugerido.
- `background.js`: Service Worker que abre o **Side Panel** do Chrome ao clicar no ícone da extensão (para permanecer aberto ao lado do Chess.com).
- `engine/stockfish-adapter.js`: Adaptador **UCI** (*Universal Chess Interface*) que executa o **Stockfish 19 (WASM)** em um *Web Worker* local e interpreta `info` e `bestmove`.
- `lib/stockfish/`: Binários locais `stockfish-19-lite-single.js` e `stockfish-19-lite-single.wasm` (compatíveis com Chrome Manifest V3 sem depender de rede externa).
- `engine/chess.js`: Tabuleiro 8x8, regras completas (roque, *en passant*, promoção, xeque, xeque-mate, afogamento), importação/exportação de FEN e `makeMove`/`undoMove`.
- `engine/eval.js`: Avaliação estática em *centipawns* combinando valor material e *Piece-Square Tables* (PST).
- `engine/search.js`: Algoritmo **Negamax** com **Poda Alfa-Beta**, ordenação de lances **MVV-LVA** e **Busca de Quiescência**, retornando estatísticas da busca.
- `popup.html`, `popup.css`, `popup.js`: Interface interativa da extensão com tabuleiro, barra de avaliação e painel **Raio-X do Motor** (permite ligar/desligar Alfa-Beta para comparar o número de nós visitados).
- `tests/engine.test.mjs`: Testes automatizados (Perft, mate, afogamento e comparação de podas).

## Como instalar no Chrome

1. Abra `chrome://extensions/` no Google Chrome.
2. Ative o **Modo do desenvolvedor** (canto superior direito).
3. Clique em **Carregar sem compactação** (*Load unpacked*).
4. Selecione a pasta deste projeto (`engine-chess`).
5. Clique no ícone do cavalo na barra de extensões para abrir e jogar!

## Rodar os testes

```bash
node --test tests/engine.test.mjs
```
