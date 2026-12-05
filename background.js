/**
 * background.js
 *
 * Service Worker (Manifest V3) para abrir o Side Panel ao clicar no ícone
 * e intermediar mensagens entre a aba do Chess.com e o painel da extensão.
 */

if (chrome?.sidePanel?.setPanelBehavior) {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err) => console.warn('sidePanel.setPanelBehavior:', err));
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'CHESSCOM_POSITION_UPDATE') {
    // Repassa a posição atualizada para o Side Panel / Popup aberto
    chrome.runtime.sendMessage(message).catch(() => {
      // Ignora erro caso o painel ainda não esteja aberto
    });
  }
  return false;
});
