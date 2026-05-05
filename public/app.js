// ======================================================
// 🕷️ ÖRÜMCEK RULETİ — İstemci Tarafı
// ======================================================

const socket = io();
window.gameSocket = socket; // game3d.js'nin erişebilmesi için

// --- DURUM ---
window.gameState = null;
window.placedSpiders = []; 
window.playerChoice = null; // 'cup' veya 'card'
window.lastTurnIndex = -1;
window.pendingStateQueue = [];
window.isWaitingForAnimation = false;

// --- GLOBAL TIMELINE ---
window.serverTimeOffset = 0;
window.activeTimelineEvent = null;
window.isTabVisible = !document.hidden;

// --- SEYIRCI DURUMU ---
window.activePlayerHasChosen = false; // Aktif oyuncu seçim yaptı mı?
window.remoteChoiceHover = null; // Aktif oyuncunun hover ettiği seçenek ('cup', 'card', null)

// --- TIMER REFERANSLARI ---
let turnAnnouncementTimer = null;
let choiceOverlayTimer = null;

// --- EKRAN YÖNETİMİ ---
function showScreen(screenId) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(screenId).classList.add('active');
}

// --- TOAST ---
function showToast(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

// --- LOBİ ---
document.getElementById('btn-create-room').addEventListener('click', () => {
  const name = document.getElementById('player-name').value.trim();
  if (!name) { showToast('Lütfen bir isim gir!', 'error'); return; }
  socket.emit('create-room', { playerName: name });
});

document.getElementById('btn-join-room').addEventListener('click', () => {
  const name = document.getElementById('player-name').value.trim();
  const code = document.getElementById('room-code-input').value.trim();
  if (!name) { showToast('Lütfen bir isim gir!', 'error'); return; }
  if (!code) { showToast('Oda kodunu gir!', 'error'); return; }
  socket.emit('join-room', { roomCode: code, playerName: name });
});

document.getElementById('player-name').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('btn-create-room').click();
});
document.getElementById('room-code-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('btn-join-room').click();
});

// --- ODA OLUŞTURULDU ---
socket.on('room-created', ({ roomCode, state }) => {
  myId = socket.id;
  window.gameState = state;
  showWaitingRoom(state);
});

// --- GAME STATE ---
socket.on('game-state', (state) => {
  myId = state.myId;
  
  if (state.serverTime) {
    window.serverTimeOffset = state.serverTime - Date.now();
  }
  
  if (window.isWaitingForAnimation && state.phase === 'playing') {
    window.pendingStateQueue.push(state);
    window.gameState = state;
    if (typeof update3DScene === 'function') {
      update3DScene(state);
    }
    return;
  }
  
  window.gameState = state;

  switch (state.phase) {
    case 'lobby': showWaitingRoom(state); break;
    case 'placing': showPlacingScreen(state); break;
    case 'playing': showGameScreen(state); break;
    case 'gameover': showGameOver(state); break;
  }
});

// --- TIMELINE EVENT (arka plan sekmesi kurtarma) ---
socket.on('timeline-event', (event) => {
  window.activeTimelineEvent = event;
});

// --- BARDAK HOVER (uzaktan) ---
socket.on('cup-hover', ({ cupIndex }) => {
  window.remoteCupHover = cupIndex;
  // Görsel güncellemeyi anında uygula
  if (typeof applyRemoteCupHover === 'function') {
    applyRemoteCupHover(cupIndex);
  }
});

// --- SEÇİM HOVER (uzaktan) ---
socket.on('choice-hover', ({ choice }) => {
  window.remoteChoiceHover = choice;
  applyRemoteChoiceHover(choice);
});

// --- OYUNCU SEÇİM YAPTI (uzaktan) ---
socket.on('player-chose', ({ choice }) => {
  window.activePlayerHasChosen = true;
  window.remoteChoiceHover = null;
  window.remoteCupHover = -1;
  // Seçim overlay'ini gizle
  document.getElementById('choice-overlay').classList.add('hidden');
  clearRemoteChoiceHover();
});

// Uzaktan gelen seçim hover'ini uygula
function applyRemoteChoiceHover(choice) {
  const cupOpt = document.getElementById('choice-cup');
  const cardOpt = document.getElementById('choice-card');
  cupOpt.classList.toggle('remote-hover', choice === 'cup');
  cardOpt.classList.toggle('remote-hover', choice === 'card');
}

function clearRemoteChoiceHover() {
  document.getElementById('choice-cup').classList.remove('remote-hover');
  document.getElementById('choice-card').classList.remove('remote-hover');
}

// --- SEKME GÖRÜNÜRLÜĞÜ ---
document.addEventListener('visibilitychange', () => {
  const wasVisible = window.isTabVisible;
  window.isTabVisible = !document.hidden;
  
  if (window.isTabVisible && !wasVisible) {
    handleTabBecameVisible();
  }
});

function handleTabBecameVisible() {
  if (window.activeTimelineEvent) {
    const serverNow = Date.now() + window.serverTimeOffset;
    const elapsed = serverNow - window.activeTimelineEvent.serverTime;
    
    if (elapsed >= window.activeTimelineEvent.duration) {
      const event = window.activeTimelineEvent;
      window.activeTimelineEvent = null;
      
      if (event.type === 'cup-flip' && typeof skipCupAnimation === 'function') {
        skipCupAnimation(event.data.cupIndex, event.data.result);
      } else if (event.type === 'full-row' && typeof skipFullRowAnimation === 'function') {
        skipFullRowAnimation(event.data.cupIndices, event.data.result);
      }
    }
  }
  
  if (window.gameState) {
    if (typeof update3DScene === 'function') update3DScene(window.gameState);
    
    if (!window.isWaitingForAnimation && window.pendingStateQueue.length > 0) {
      const latestState = window.pendingStateQueue[window.pendingStateQueue.length - 1];
      window.pendingStateQueue = [];
      window.gameState = latestState;
      showGameScreen(latestState);
    }
  }
}

// --- BEKLEME ODASI ---
function showWaitingRoom(state) {
  showScreen('screen-waiting');
  document.getElementById('display-room-code').textContent = state.roomCode;

  const list = document.getElementById('player-list');
  list.innerHTML = '';
  state.players.forEach(p => {
    const div = document.createElement('div');
    div.className = 'player-item';
    div.innerHTML = `
      <div class="player-color-dot" style="background:${p.color}"></div>
      <span class="player-item-name">${escapeHtml(p.name)}</span>
      ${p.id === state.hostId ? '<span class="player-item-host">👑 Host</span>' : ''}
    `;
    list.appendChild(div);
  });

  const startBtn = document.getElementById('btn-start-game');
  if (state.isHost && state.players.length >= 2) {
    startBtn.classList.remove('hidden');
  } else {
    startBtn.classList.add('hidden');
  }
}

document.getElementById('btn-copy-code').addEventListener('click', () => {
  const code = document.getElementById('display-room-code').textContent;
  navigator.clipboard.writeText(code).then(() => showToast('Kod kopyalandı!', 'success'));
});

document.getElementById('btn-start-game').addEventListener('click', () => {
  socket.emit('start-game');
});

// --- YERLEŞTİRME ---
function showPlacingScreen(state) {
  showScreen('screen-placing');
  if (typeof update3DScene === 'function') update3DScene(state);
}

socket.on('spider-placed', ({ cupIndex, placedCount }) => {
  window.placedSpiders.push(cupIndex);
  document.getElementById('placed-count').textContent = placedCount;
  if (window.gameState && typeof update3DScene === 'function') update3DScene(window.gameState);
  showToast(`Örümcek yerleştirildi! (${placedCount}/3)`, 'success');
});

socket.on('placement-progress', ({ progress }) => {
  const container = document.getElementById('placement-progress');
  container.innerHTML = '';
  progress.forEach(p => {
    const div = document.createElement('div');
    div.className = `pp-item ${p.ready ? 'ready' : 'waiting'}`;
    div.textContent = `${p.name}: ${p.ready ? '✅ Hazır' : '⏳ Yerleştiriyor...'}`;
    container.appendChild(div);
  });
});

socket.on('all-placed', ({ currentPlayer }) => {
  const flash = document.getElementById('flash-overlay');
  flash.classList.remove('hidden');
  flash.classList.add('flash-active');
  window.placedSpiders = [];
  setTimeout(() => { flash.classList.remove('flash-active'); flash.classList.add('hidden'); }, 900);
  showToast(`Oyun başlıyor! İlk sıra: ${currentPlayer.name}`, 'info');
});

// --- SEÇİM HOVER EVENT'LERİ (aktif oyuncu → herkese) ---
document.getElementById('choice-cup').addEventListener('mouseenter', () => {
  if (!window.gameState || !window.gameState.isMyTurn) return;
  socket.emit('choice-hover', { choice: 'cup' });
});
document.getElementById('choice-card').addEventListener('mouseenter', () => {
  if (!window.gameState || !window.gameState.isMyTurn) return;
  socket.emit('choice-hover', { choice: 'card' });
});
document.getElementById('choice-cup').addEventListener('mouseleave', () => {
  if (!window.gameState || !window.gameState.isMyTurn) return;
  socket.emit('choice-hover', { choice: null });
});
document.getElementById('choice-card').addEventListener('mouseleave', () => {
  if (!window.gameState || !window.gameState.isMyTurn) return;
  socket.emit('choice-hover', { choice: null });
});

// --- BARDAK SEÇİLDİ ---
document.getElementById('btn-choice-cup').addEventListener('click', () => {
  if (!window.gameState || !window.gameState.isMyTurn) return;
  window.playerChoice = 'cup';
  socket.emit('player-chose', { choice: 'cup' });
  showGameScreen(window.gameState);
});

// --- AMBALAJ SEÇİLDİ ---
document.getElementById('btn-choice-card').addEventListener('click', () => {
  if (!window.gameState || !window.gameState.isMyTurn) return;
  window.playerChoice = 'card';
  socket.emit('player-chose', { choice: 'card' });
  showGameScreen(window.gameState);
  socket.emit('draw-card');
});

// --- OYUN EKRANI ---
function showGameScreen(state) {
  showScreen('screen-game');
  renderPlayersBarTo(state, 'players-bar');
  renderTurnInfo(state);
  renderGameBoard(state);
  renderActionBar(state);

  // Animasyon sırasında overlay gösterme
  if (window.isWaitingForAnimation || window.isAnimatingCup) {
    document.getElementById('choice-overlay').classList.add('hidden');
    document.getElementById('turn-announcement-overlay').classList.add('hidden');
    return;
  }

  const cp = state.players[state.currentPlayerIndex];
  const choiceOverlay = document.getElementById('choice-overlay');
  const annOverlay = document.getElementById('turn-announcement-overlay');
  const spectatorLabel = document.getElementById('choice-spectator-label');

  // Tur değişti mi?
  let isNewTurn = false;
  if (window.lastTurnIndex !== state.currentPlayerIndex) {
    window.lastTurnIndex = state.currentPlayerIndex;
    isNewTurn = true;

    // Seyirci durumunu sıfırla
    window.activePlayerHasChosen = false;
    window.remoteChoiceHover = null;
    window.remoteCupHover = -1;
    clearRemoteChoiceHover();

    // Timer temizle
    if (turnAnnouncementTimer) { clearTimeout(turnAnnouncementTimer); turnAnnouncementTimer = null; }
    if (choiceOverlayTimer) { clearTimeout(choiceOverlayTimer); choiceOverlayTimer = null; }

    // Duyuru metni
    const annText = document.getElementById('turn-announcement-text');
    if (state.isMyTurn) {
      annText.textContent = "SIRA SENDE!";
    } else {
      annText.textContent = `SIRA ${cp.name.toUpperCase()}'DE!`;
    }

    annOverlay.classList.remove('hidden');
    turnAnnouncementTimer = setTimeout(() => {
      annOverlay.classList.add('hidden');
      turnAnnouncementTimer = null;
    }, 2500);
  }

  // === SEÇİM OVERLAY MANTIGI ===
  const isChoicePhase = !state.pendingAction;

  if (state.isMyTurn && isChoicePhase && window.playerChoice === null) {
    // --- AKTİF OYUNCU: interaktif seçim overlay ---
    choiceOverlay.classList.remove('spectator');
    spectatorLabel.classList.add('hidden');

    if (isNewTurn) {
      choiceOverlay.classList.add('hidden');
      choiceOverlayTimer = setTimeout(() => {
        if (window.isWaitingForAnimation || window.isAnimatingCup) return;
        if (window.playerChoice !== null) return;
        resetChoiceAnimations();
        choiceOverlay.classList.remove('hidden');
        choiceOverlayTimer = null;
      }, 2500);
    } else {
      resetChoiceAnimations();
      choiceOverlay.classList.remove('hidden');
    }

  } else if (!state.isMyTurn && isChoicePhase && !window.activePlayerHasChosen) {
    // --- SEYİRCİ: salt okunur seçim overlay ---
    choiceOverlay.classList.add('spectator');
    spectatorLabel.textContent = `${cp.name.toUpperCase()} SEÇİYOR...`;
    spectatorLabel.classList.remove('hidden');

    // Uzaktan gelen hover'ı uygula
    applyRemoteChoiceHover(window.remoteChoiceHover);

    if (isNewTurn) {
      choiceOverlay.classList.add('hidden');
      choiceOverlayTimer = setTimeout(() => {
        if (window.isWaitingForAnimation || window.isAnimatingCup) return;
        if (window.activePlayerHasChosen) return;
        resetChoiceAnimations();
        choiceOverlay.classList.remove('hidden');
        choiceOverlayTimer = null;
      }, 2500);
    } else {
      resetChoiceAnimations();
      choiceOverlay.classList.remove('hidden');
    }

  } else {
    choiceOverlay.classList.add('hidden');
  }
}

function resetChoiceAnimations() {
  const optCup = document.getElementById('choice-cup');
  const optCard = document.getElementById('choice-card');
  const optOr = document.querySelector('.choice-or');
  
  optCup.classList.remove('slide-from-left');
  optCard.classList.remove('slide-from-right');
  optOr.classList.remove('fade-in-delay');
  
  void optCup.offsetWidth;
  
  optCup.classList.add('slide-from-left');
  optCard.classList.add('slide-from-right');
  optOr.classList.add('fade-in-delay');
}

function renderPlayersBarTo(state, containerId) {
  const bar = document.getElementById(containerId);
  bar.innerHTML = '';
  state.players.forEach(p => {
    const panel = document.createElement('div');
    panel.className = `player-panel ${p.isCurrentPlayer ? 'active-turn' : ''} ${p.eliminated ? 'eliminated' : ''}`;
    const hearts = '❤️'.repeat(Math.max(0, p.health)) + '🖤'.repeat(Math.max(0, p.maxHealth - p.health));
    panel.innerHTML = `
      <div class="p-color" style="background:${p.color}"></div>
      <span class="p-name">${escapeHtml(p.name)}</span>
      <span class="p-hearts">${hearts}</span>
    `;
    bar.appendChild(panel);
  });
}

function renderTurnInfo(state) {
  const currentPlayer = state.players[state.currentPlayerIndex];
  if (currentPlayer) {
    document.getElementById('turn-player-name').textContent = currentPlayer.name;
    document.getElementById('turn-player-name').style.color = currentPlayer.color;
  }
  const arrow = state.turnDirection === 1 ? '→' : '←';
  document.getElementById('turn-direction-indicator').textContent = arrow;
}

function renderGameBoard(state) {
  if (typeof update3DScene === 'function') update3DScene(state);
}

function renderActionBar(state) {
  const btn = document.getElementById('btn-draw-card');
  const info = document.getElementById('action-info');

  btn.classList.add('hidden');

  if (state.isMyTurn && !state.pendingAction) {
    if (window.playerChoice === 'cup') {
      info.textContent = 'Bir bardak seç ve aç!';
    } else if (window.playerChoice === 'card') {
      info.textContent = 'Kart çekiliyor...';
    } else {
      info.textContent = 'Hamleni seç...';
    }
  } else if (state.isMyTurn && state.pendingAction) {
    if (state.pendingAction.type === 'open-cups') {
      info.textContent = `${state.pendingAction.remaining} bardak daha açmalısın!`;
    } else if (state.pendingAction.type === 'full-row') {
      info.textContent = 'Bir bardağa tıkla — satır/sütun açılacak!';
    } else if (state.pendingAction.type === 'open-2x2') {
      info.textContent = 'Bir bardağa tıkla — 2×2 blok açılacak!';
    } else if (state.pendingAction.type === 'scan-3x3') {
      info.textContent = 'Taramak istediğin bardağa tıkla';
      document.getElementById('scan-overlay-text').classList.remove('hidden');
    } else if (state.pendingAction.type === 'pick-for-other') {
      info.textContent = 'Bir oyuncu seç!';
    } else if (state.pendingAction.type === 'open-cups-for-other') {
      info.textContent = `${state.pendingAction.targetPlayerName} için bir bardak seç!`;
    }
  } else {
    const cp = state.players[state.currentPlayerIndex];
    info.textContent = cp ? `${cp.name} oynuyor...` : '';
  }

  if (!state.pendingAction || state.pendingAction.type !== 'scan-3x3') {
    document.getElementById('scan-overlay-text').classList.add('hidden');
  }
}

// --- SOCKET OLAYLARI ---

// Bardak açıldı
socket.on('cup-flipped', (result) => {
  window.playerChoice = null;
  window.activePlayerHasChosen = true;
  window.isWaitingForAnimation = true;
  
  if (turnAnnouncementTimer) { clearTimeout(turnAnnouncementTimer); turnAnnouncementTimer = null; }
  if (choiceOverlayTimer) { clearTimeout(choiceOverlayTimer); choiceOverlayTimer = null; }
  document.getElementById('choice-overlay').classList.add('hidden');
  document.getElementById('turn-announcement-overlay').classList.add('hidden');
  clearRemoteChoiceHover();
  
  function handleAnimationDone() {
    window.onAnimationComplete = null;
    window.activeTimelineEvent = null;
    
    if (result.hasSpider) {
      showToast(`🕷️ Örümcek! ${result.hitSpiders.map(s => s.ownerName).join(', ')} tarafından konulmuş!`, 'error');
      document.getElementById('three-container').classList.add('shake');
      setTimeout(() => document.getElementById('three-container').classList.remove('shake'), 500);
    }
    if (result.eliminated) showToast(`💀 Oyuncu elendi!`, 'error');
    if (result.winner) {
      setTimeout(() => showGameOver({ winner: result.winner }), 1500);
      window.isWaitingForAnimation = false;
      window.pendingStateQueue = [];
      return;
    }
    
    window.isWaitingForAnimation = false;
    if (window.pendingStateQueue.length > 0) {
      const latestState = window.pendingStateQueue[window.pendingStateQueue.length - 1];
      window.pendingStateQueue = [];
      window.gameState = latestState;
      showGameScreen(latestState);
    }
  }
  
  window.onAnimationComplete = handleAnimationDone;
  
  setTimeout(() => {
    if (window.isWaitingForAnimation) {
      console.warn('Animasyon zaman aşımı - zorla devam ediliyor');
      window.isAnimatingCup = false;
      handleAnimationDone();
    }
  }, 8000);
});

// Kart çekildi
socket.on('card-drawn', (result) => {
  window.playerChoice = null;
  window.activePlayerHasChosen = true;
  document.getElementById('choice-overlay').classList.add('hidden');
  clearRemoteChoiceHover();
  showCardModal(result.card, result.effect);

  // pick-for-other kartı ise oyuncu seçim modalını göster
  if (result.card.id === 'pick-for-other' && result.otherPlayers && window.gameState && window.gameState.isMyTurn) {
    // Kart modalı kapandığında oyuncu seçimi göster
    window.pendingPickForOther = result.otherPlayers;
  }
});

// Full Row sonucu
socket.on('full-row-result', (result) => {
  window.playerChoice = null;
  window.activePlayerHasChosen = true;
  window.isWaitingForAnimation = true;
  
  if (turnAnnouncementTimer) { clearTimeout(turnAnnouncementTimer); turnAnnouncementTimer = null; }
  if (choiceOverlayTimer) { clearTimeout(choiceOverlayTimer); choiceOverlayTimer = null; }
  document.getElementById('choice-overlay').classList.add('hidden');
  document.getElementById('turn-announcement-overlay').classList.add('hidden');
  clearRemoteChoiceHover();
  
  function handleFullRowDone() {
    window.onAnimationComplete = null;
    window.activeTimelineEvent = null;
    
    const direction = result.isRow ? 'Satır' : 'Sütun';
    showToast(`📏 ${direction} ${result.rowOrCol + 1} açıldı! ${result.totalDamage > 0 ? `${result.totalDamage} hasar!` : 'Güvenli!'}`, result.totalDamage > 0 ? 'error' : 'success');
    if (result.eliminated) showToast(`💀 Oyuncu elendi!`, 'error');
    if (result.winner) {
      setTimeout(() => showGameOver({ winner: result.winner }), 1500);
      window.isWaitingForAnimation = false;
      window.pendingStateQueue = [];
      return;
    }
    
    window.isWaitingForAnimation = false;
    if (window.pendingStateQueue.length > 0) {
      const latestState = window.pendingStateQueue[window.pendingStateQueue.length - 1];
      window.pendingStateQueue = [];
      window.gameState = latestState;
      showGameScreen(latestState);
    }
  }
  
  window.onAnimationComplete = handleFullRowDone;
  
  setTimeout(() => {
    if (window.isWaitingForAnimation) {
      console.warn('Full-row animasyon zaman aşımı');
      window.isAnimatingCup = false;
      handleFullRowDone();
    }
  }, 8000);
});

// Scan sonucu
socket.on('scan-result', (result) => {
  showToast(`🔍 Bu alanda ${result.spiderCount} örümcek var!`, 'info');
});

// 2×2 Blok sonucu
socket.on('block-2x2-result', (result) => {
  window.playerChoice = null;
  window.activePlayerHasChosen = true;
  window.isWaitingForAnimation = true;

  if (turnAnnouncementTimer) { clearTimeout(turnAnnouncementTimer); turnAnnouncementTimer = null; }
  if (choiceOverlayTimer) { clearTimeout(choiceOverlayTimer); choiceOverlayTimer = null; }
  document.getElementById('choice-overlay').classList.add('hidden');
  document.getElementById('turn-announcement-overlay').classList.add('hidden');
  clearRemoteChoiceHover();

  function handle2x2Done() {
    window.onAnimationComplete = null;
    window.activeTimelineEvent = null;

    showToast(`💣 2×2 blok açıldı! ${result.totalDamage > 0 ? `${result.totalDamage} hasar!` : 'Güvenli!'}`, result.totalDamage > 0 ? 'error' : 'success');
    if (result.eliminated) showToast(`💀 Oyuncu elendi!`, 'error');
    if (result.winner) {
      setTimeout(() => showGameOver({ winner: result.winner }), 1500);
      window.isWaitingForAnimation = false;
      window.pendingStateQueue = [];
      return;
    }

    window.isWaitingForAnimation = false;
    if (window.pendingStateQueue.length > 0) {
      const latestState = window.pendingStateQueue[window.pendingStateQueue.length - 1];
      window.pendingStateQueue = [];
      window.gameState = latestState;
      showGameScreen(latestState);
    }
  }

  window.onAnimationComplete = handle2x2Done;
  setTimeout(() => {
    if (window.isWaitingForAnimation) {
      console.warn('2x2 animasyon zaman aşımı');
      window.isAnimatingCup = false;
      handle2x2Done();
    }
  }, 8000);
});

// Başkası için bardak açıldı
socket.on('cup-flipped-for-other', (result) => {
  window.playerChoice = null;
  window.activePlayerHasChosen = true;
  window.isWaitingForAnimation = true;

  if (turnAnnouncementTimer) { clearTimeout(turnAnnouncementTimer); turnAnnouncementTimer = null; }
  if (choiceOverlayTimer) { clearTimeout(choiceOverlayTimer); choiceOverlayTimer = null; }
  document.getElementById('choice-overlay').classList.add('hidden');
  document.getElementById('turn-announcement-overlay').classList.add('hidden');
  document.getElementById('player-pick-modal').classList.add('hidden');
  clearRemoteChoiceHover();

  function handleForOtherDone() {
    window.onAnimationComplete = null;
    window.activeTimelineEvent = null;

    if (result.hasSpider) {
      showToast(`🎯 ${result.targetPlayer.name} örümceğe denk geldi! ${result.damage} hasar!`, 'error');
      document.getElementById('three-container').classList.add('shake');
      setTimeout(() => document.getElementById('three-container').classList.remove('shake'), 500);
    } else {
      showToast(`🎯 ${result.targetPlayer.name} güvende!`, 'success');
    }
    if (result.eliminated) showToast(`💀 ${result.targetPlayer.name} elendi!`, 'error');
    if (result.winner) {
      setTimeout(() => showGameOver({ winner: result.winner }), 1500);
      window.isWaitingForAnimation = false;
      window.pendingStateQueue = [];
      return;
    }

    window.isWaitingForAnimation = false;
    if (window.pendingStateQueue.length > 0) {
      const latestState = window.pendingStateQueue[window.pendingStateQueue.length - 1];
      window.pendingStateQueue = [];
      window.gameState = latestState;
      showGameScreen(latestState);
    }
  }

  window.onAnimationComplete = handleForOtherDone;
  setTimeout(() => {
    if (window.isWaitingForAnimation) {
      console.warn('For-other animasyon zaman aşımı');
      window.isAnimatingCup = false;
      handleForOtherDone();
    }
  }, 8000);
});

// Başkası için oyuncu seçildi
socket.on('pick-for-other-result', (result) => {
  showToast(`🎯 ${result.targetPlayer.name} için bardak seçiliyor!`, 'info');
  document.getElementById('player-pick-modal').classList.add('hidden');
});

// Kart modal
function showCardModal(card, effect) {
  const modal = document.getElementById('card-modal');
  document.getElementById('card-emoji').textContent = card.emoji;
  document.getElementById('card-name').textContent = card.name;
  document.getElementById('card-effect').textContent = effect;
  const face = modal.querySelector('.card-face');
  face.className = `card-face ${card.type === 'good' ? 'good' : 'bad'}`;
  modal.classList.remove('hidden');
}

document.getElementById('btn-close-card').addEventListener('click', () => {
  document.getElementById('card-modal').classList.add('hidden');

  // pick-for-other kartı bekliyor mu?
  if (window.pendingPickForOther) {
    showPlayerPickModal(window.pendingPickForOther);
    window.pendingPickForOther = null;
  }
});

// Oyuncu seçim modalı (Başkası İçin Seç kartı)
function showPlayerPickModal(players) {
  const modal = document.getElementById('player-pick-modal');
  const list = document.getElementById('player-pick-list');
  list.innerHTML = '';

  players.forEach(p => {
    const btn = document.createElement('button');
    btn.className = 'player-pick-btn';
    btn.innerHTML = `<div class="player-pick-dot" style="background:${p.color}"></div><span>${escapeHtml(p.name)}</span>`;
    btn.addEventListener('click', () => {
      socket.emit('pick-for-other', { targetPlayerId: p.id });
      modal.classList.add('hidden');
    });
    list.appendChild(btn);
  });

  modal.classList.remove('hidden');
}

// --- OYUN SONU ---
function showGameOver(state) {
  showScreen('screen-gameover');
  if (state.winner) {
    document.getElementById('winner-name').textContent = state.winner.name;
    document.getElementById('winner-name').style.color = state.winner.color;
  }
  spawnConfetti();
}

function spawnConfetti() {
  const container = document.getElementById('confetti-container');
  container.innerHTML = '';
  const colors = ['#cc2233', '#44cc66', '#ffcc00', '#ee8822', '#3388dd', '#ff6699'];
  for (let i = 0; i < 60; i++) {
    const piece = document.createElement('div');
    piece.className = 'confetti-piece';
    piece.style.left = Math.random() * 100 + 'vw';
    piece.style.background = colors[Math.floor(Math.random() * colors.length)];
    piece.style.animationDuration = (Math.random() * 2 + 2) + 's';
    piece.style.animationDelay = (Math.random() * 2) + 's';
    piece.style.width = (Math.random() * 8 + 6) + 'px';
    piece.style.height = (Math.random() * 8 + 6) + 'px';
    piece.style.borderRadius = Math.random() > 0.5 ? '50%' : '2px';
    container.appendChild(piece);
  }
}

document.getElementById('btn-play-again').addEventListener('click', () => {
  window.location.reload();
});

// --- HATA ---
socket.on('error-msg', ({ message }) => {
  showToast(message, 'error');
});

// --- YARDIMCI ---
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
