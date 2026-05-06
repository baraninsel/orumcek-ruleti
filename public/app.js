// ======================================================
// 🕷️ ÖRÜMCEK RULETİ — İstemci Tarafı
// ======================================================

const socket = io();
window.gameSocket = socket; // game3d.js'nin erişebilmesi için

// --- DURUM ---
window.gameState = null;
window.placedSpiders = []; 
window.playerChoice = null; // 'cup' veya 'card' (sadece benim için)
window.activePlayerChoice = null; // Aktif oyuncunun yaptığı seçim (herkes için)
window.lastTurnIndex = -1;
window.pendingStateQueue = [];
window.isWaitingForAnimation = false;
window.cardModalOpen = false; // Kart modalı açık mı?
window.pendingAnimationType = null; // Sunucudan gelen animasyon tipi
window.roomCodeVisible = false; // Oda kodu görünür mü?
window.currentRoomCode = ''; // Gerçek oda kodu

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

// --- SES KAYDI & ÇALMA ---
let mediaRecorder;
let audioChunks = [];
let recordedAudioBase64 = null;
const audioContext = new (window.AudioContext || window.webkitAudioContext)();
let recordTimer = null;
let recordInterval = null;

function getRecordDuration() {
  const filterType = document.getElementById('voice-filter-select')?.value || 'normal';
  let playbackRate = 1.0;
  if (filterType === 'high') playbackRate = 1.6;
  else if (filterType === 'deep') playbackRate = 0.6;
  else if (filterType === 'fast') playbackRate = 2.0;
  
  // Hedef çalma süresi 1.5 saniye (1500ms)
  return 1500 * playbackRate;
}

document.getElementById('voice-filter-select')?.addEventListener('change', () => {
  const durationMs = getRecordDuration();
  document.getElementById('btn-record-voice').textContent = `🔴 Kayda Başla (${(durationMs/1000).toFixed(1)}sn)`;
});

async function populateMicrophones() {
  try {
    await navigator.mediaDevices.getUserMedia({ audio: true });
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices.filter(device => device.kind === 'audioinput');
    
    const micSelect = document.getElementById('mic-select');
    if (!micSelect) return;
    
    micSelect.innerHTML = '';
    if (audioInputs.length === 0) {
      micSelect.innerHTML = '<option value="">Mikrofon bulunamadı</option>';
      return;
    }
    
    audioInputs.forEach((device, index) => {
      const option = document.createElement('option');
      option.value = device.deviceId;
      option.text = device.label || `Mikrofon ${index + 1}`;
      micSelect.appendChild(option);
    });
  } catch (err) {
    console.error('Mikrofonlar alınamadı:', err);
  }
}

document.getElementById('btn-open-voice-modal')?.addEventListener('click', () => {
  document.getElementById('voice-record-modal').classList.remove('hidden');
  populateMicrophones();
});

document.getElementById('btn-close-voice-modal')?.addEventListener('click', () => {
  document.getElementById('voice-record-modal').classList.add('hidden');
});

document.getElementById('btn-record-voice')?.addEventListener('click', async () => {
  try {
    const micSelect = document.getElementById('mic-select');
    const deviceId = micSelect ? micSelect.value : null;
    
    const constraints = {
      audio: deviceId && deviceId !== 'default' ? { deviceId: { exact: deviceId } } : true
    };
    
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    
    // Daha küçük dosya boyutu için mimeType ve düşük bitrate kullanmayı dene
    let options = { audioBitsPerSecond: 32000 };
    if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
      options.mimeType = 'audio/webm;codecs=opus';
    } else if (MediaRecorder.isTypeSupported('audio/mp4')) {
      options.mimeType = 'audio/mp4'; // Safari fallback
    }
    
    mediaRecorder = new MediaRecorder(stream, options);
    audioChunks = [];

    mediaRecorder.ondataavailable = e => {
      if (e.data.size > 0) audioChunks.push(e.data);
    };

    mediaRecorder.onstop = () => {
      const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
      const reader = new FileReader();
      reader.readAsDataURL(audioBlob);
      reader.onloadend = () => {
        recordedAudioBase64 = reader.result;
        document.getElementById('voice-preview-section').classList.remove('hidden');
      };
      stream.getTracks().forEach(track => track.stop());
    };

    mediaRecorder.start();
    document.getElementById('btn-record-voice').classList.add('hidden');
    
    const progressContainer = document.getElementById('record-progress-container');
    const progressBar = document.getElementById('record-progress-bar');
    progressContainer.classList.remove('hidden');
    progressBar.style.width = '100%';
    
    const targetDuration = getRecordDuration();
    let timeLeft = targetDuration;
    const intervalTime = 50;
    
    if (recordInterval) clearInterval(recordInterval);
    if (recordTimer) clearTimeout(recordTimer);
    
    recordInterval = setInterval(() => {
      timeLeft -= intervalTime;
      const percentage = Math.max(0, (timeLeft / targetDuration) * 100);
      progressBar.style.width = `${percentage}%`;
      
      if (timeLeft <= 0) {
        clearInterval(recordInterval);
      }
    }, intervalTime);
    
    recordTimer = setTimeout(() => {
      if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        mediaRecorder.stop();
        document.getElementById('btn-record-voice').classList.remove('hidden');
        progressContainer.classList.add('hidden');
      }
    }, targetDuration);
  } catch (err) {
    showToast('Mikrofon erişimi reddedildi!', 'error');
  }
});


document.getElementById('btn-play-voice')?.addEventListener('click', () => {
  if (!recordedAudioBase64) return;
  const filterType = document.getElementById('voice-filter-select').value;
  playVoice(recordedAudioBase64, filterType);
});

document.getElementById('btn-save-voice')?.addEventListener('click', () => {
  if (!recordedAudioBase64) return;
  const filterType = document.getElementById('voice-filter-select').value;
  socket.emit('save-voice', { audioData: recordedAudioBase64, filterType });
  document.getElementById('voice-record-modal').classList.add('hidden');
  showToast('Ses kaydedildi!', 'success');
});

function playVoice(base64Audio, filterType) {
  fetch(base64Audio)
    .then(res => res.blob())
    .then(blob => blob.arrayBuffer())
    .then(arrayBuffer => audioContext.decodeAudioData(arrayBuffer))
    .then(audioBuffer => {
      const source = audioContext.createBufferSource();
      source.buffer = audioBuffer;

      if (filterType === 'high') {
        source.playbackRate.value = 1.6;
        source.connect(audioContext.destination);
      } else if (filterType === 'deep') {
        source.playbackRate.value = 0.6;
        source.connect(audioContext.destination);
      } else if (filterType === 'fast') {
        source.playbackRate.value = 2.0;
        source.connect(audioContext.destination);
      } else if (filterType === 'robot') {
        const osc = audioContext.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = 50;
        const gainNode = audioContext.createGain();
        osc.connect(gainNode.gain);
        source.connect(gainNode);
        gainNode.connect(audioContext.destination);
        osc.start();
        source.onended = () => osc.stop();
      } else if (filterType === 'echo') {
        const delay = audioContext.createDelay();
        delay.delayTime.value = 0.3;
        const feedback = audioContext.createGain();
        feedback.gain.value = 0.4;
        delay.connect(feedback);
        feedback.connect(delay);
        source.connect(delay);
        source.connect(audioContext.destination);
        delay.connect(audioContext.destination);
      } else {
        source.connect(audioContext.destination);
      }

      source.start();
    }).catch(e => console.error("Ses oynatılamadı", e));
}

function playSpidersVoices(hitSpiders) {
  if (!hitSpiders || hitSpiders.length === 0) return;
  hitSpiders.forEach((spider, index) => {
    if (spider.voiceData && spider.voiceData.audioData) {
      setTimeout(() => {
        playVoice(spider.voiceData.audioData, spider.voiceData.filterType);
      }, index * 500); // Birden fazla örümcek varsa sırayla çal
    }
  });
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
  window.currentRoomCode = roomCode;
  window.roomCodeVisible = false; // Başta gizli
  showWaitingRoom(state);
});

// --- GAME STATE ---
socket.on('game-state', (state) => {
  myId = state.myId;
  
  if (state.serverTime) {
    window.serverTimeOffset = state.serverTime - Date.now();
  }
  
  // Lobby fazına geçişte animasyon kilidi her zaman kaldırılmalı
  if (state.phase === 'lobby') {
    window.isWaitingForAnimation = false;
    window.isAnimatingCup = false;
    window.pendingStateQueue = [];
  }
  
  if (window.isWaitingForAnimation && (state.phase === 'playing' || state.phase === 'gameover')) {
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
  window.activePlayerChoice = choice;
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
  
  // Önceki oyundan kalan durumları sıfırla
  window.isIntroAnimationPlayed = false;
  window.isWaitingForAnimation = false;
  window.isAnimatingCup = false;
  window.pendingStateQueue = [];
  
  // 3D sahneyi kesin olarak gizle
  const threeContainer = document.getElementById('three-container');
  if (threeContainer) {
    threeContainer.style.display = 'none';
    threeContainer.style.visibility = 'hidden';
    if (threeContainer.querySelector('canvas')) {
       threeContainer.querySelector('canvas').style.display = 'none';
    }
  }
  
  // Oda kodunu kaydet
  if (state.roomCode) {
    window.currentRoomCode = state.roomCode;
  }
  
  // Oda kodunu göster/gizle durumuna göre ayarla
  const codeEl = document.getElementById('display-room-code');
  if (window.roomCodeVisible) {
    codeEl.textContent = window.currentRoomCode;
    codeEl.classList.remove('censored');
    document.getElementById('btn-toggle-code').textContent = '👁️';
  } else {
    codeEl.textContent = '******';
    codeEl.classList.add('censored');
    document.getElementById('btn-toggle-code').textContent = '👁️‍🗨️';
  }

  const list = document.getElementById('player-list');
  list.innerHTML = '';
  state.players.forEach(p => {
    const div = document.createElement('div');
    div.className = 'player-item';
    
    let kickHtml = '';
    // Host ise ve bu oyuncu host değilse, kick butonu göster
    if (state.isHost && p.id !== state.hostId) {
      kickHtml = `<button class="btn-kick" data-player-id="${p.id}" title="Oyuncuyu At">❌ At</button>`;
    }
    
    div.innerHTML = `
      <div class="player-color-dot" style="background:${p.color}"></div>
      <span class="player-item-name">${escapeHtml(p.name)}</span>
      ${p.hasVoice ? '<span title="Ses Kaydedildi" style="margin-left: 5px;">🎙️</span>' : ''}
      ${p.id === state.hostId ? '<span class="player-item-host">👑 Host</span>' : ''}
      ${kickHtml}
    `;
    list.appendChild(div);
  });

  // Kick butonlarına event listener ekle
  list.querySelectorAll('.btn-kick').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const targetId = e.currentTarget.getAttribute('data-player-id');
      if (targetId) {
        socket.emit('kick-player', { targetPlayerId: targetId });
      }
    });
  });

  const startBtn = document.getElementById('btn-start-game');
  if (state.isHost && state.players.length >= 2) {
    startBtn.classList.remove('hidden');
  } else {
    startBtn.classList.add('hidden');
  }
}

// --- ODA KODU GÖRÜNÜRLÜk TOGGLE ---
document.getElementById('btn-toggle-code').addEventListener('click', () => {
  window.roomCodeVisible = !window.roomCodeVisible;
  const codeEl = document.getElementById('display-room-code');
  const toggleBtn = document.getElementById('btn-toggle-code');
  
  if (window.roomCodeVisible) {
    codeEl.textContent = window.currentRoomCode;
    codeEl.classList.remove('censored');
    toggleBtn.textContent = '👁️';
  } else {
    codeEl.textContent = '******';
    codeEl.classList.add('censored');
    toggleBtn.textContent = '👁️‍🗨️';
  }
});

document.getElementById('btn-copy-code').addEventListener('click', () => {
  // Her zaman gerçek kodu kopyala (görünür olsun olmasın)
  navigator.clipboard.writeText(window.currentRoomCode).then(() => showToast('Kod kopyalandı!', 'success'));
});

// --- LOBİDEN AYRIL ---
document.getElementById('btn-leave-room').addEventListener('click', () => {
  socket.emit('leave-room');
  window.gameState = null;
  window.currentRoomCode = '';
  window.roomCodeVisible = false;
  showScreen('screen-lobby');
  showToast('Lobiden ayrıldın.', 'info');
});

// --- ATILDIN BİLDİRİMİ ---
socket.on('kicked', () => {
  window.gameState = null;
  window.currentRoomCode = '';
  window.roomCodeVisible = false;
  showScreen('screen-lobby');
  showToast('Lobiden atıldın!', 'error');
});

socket.on('player-kicked', ({ playerName }) => {
  showToast(`${playerName} lobiden atıldı.`, 'info');
});

document.getElementById('btn-start-game').addEventListener('click', () => {
  if (!window.gameState) return;
  const playersWithoutVoice = window.gameState.players.filter(p => !p.hasVoice);
  if (playersWithoutVoice.length > 0) {
    const names = playersWithoutVoice.map(p => p.name).join(', ');
    document.getElementById('missing-voice-text').textContent = `${playersWithoutVoice.length} kişi sesini kaydetmedi: ${names}. Yine de oyunu başlatmak istiyor musun?`;
    document.getElementById('missing-voice-modal').classList.remove('hidden');
    return;
  }
  socket.emit('start-game');
});

document.getElementById('btn-confirm-start').addEventListener('click', () => {
  document.getElementById('missing-voice-modal').classList.add('hidden');
  socket.emit('start-game');
});

document.getElementById('btn-cancel-start').addEventListener('click', () => {
  document.getElementById('missing-voice-modal').classList.add('hidden');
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
  window.placedSpiders = [];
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
document.getElementById('choice-cup').addEventListener('click', () => {
  if (!window.gameState || !window.gameState.isMyTurn) return;
  if (window.isAnimatingCup || window.isWaitingForAnimation) return;
  window.playerChoice = 'cup';
  window.activePlayerChoice = 'cup';
  socket.emit('player-chose', { choice: 'cup' });
  showGameScreen(window.gameState);
});

// --- AMBALAJ SEÇİLDİ ---
document.getElementById('choice-card').addEventListener('click', () => {
  if (!window.gameState || !window.gameState.isMyTurn) return;
  if (window.isAnimatingCup || window.isWaitingForAnimation) return;
  window.playerChoice = 'card';
  window.activePlayerChoice = 'card';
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
  updateGoodCardChance(state);

  // Animasyon sırasında overlay gösterme
  if (window.isWaitingForAnimation || window.isAnimatingCup) {
    document.getElementById('choice-overlay').classList.add('hidden');
    document.getElementById('turn-announcement-overlay').classList.add('hidden');
    return;
  }

  // Kart modalı açıkken veya pendingCardAcknowledge aktifken
  // sıra duyurusu ve seçim overlay'ini gösterme
  const hasPendingAck = state.pendingCardAcknowledge != null;
  if (hasPendingAck || window.cardModalOpen) {
    document.getElementById('choice-overlay').classList.add('hidden');
    document.getElementById('turn-announcement-overlay').classList.add('hidden');
    // Timer'ları temizle
    if (turnAnnouncementTimer) { clearTimeout(turnAnnouncementTimer); turnAnnouncementTimer = null; }
    if (choiceOverlayTimer) { clearTimeout(choiceOverlayTimer); choiceOverlayTimer = null; }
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
    window.activePlayerChoice = null;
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
        if (window.cardModalOpen) return;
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
        if (window.cardModalOpen) return;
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
  window.activePlayerChoice = null;
  window.activePlayerHasChosen = true;
  window.isWaitingForAnimation = true;
  window.pendingAnimationType = result.animationType || 'CLASSIC'; // Sunucudan gelen animasyon tipi
  
  if (turnAnnouncementTimer) { clearTimeout(turnAnnouncementTimer); turnAnnouncementTimer = null; }
  if (choiceOverlayTimer) { clearTimeout(choiceOverlayTimer); choiceOverlayTimer = null; }
  document.getElementById('choice-overlay').classList.add('hidden');
  document.getElementById('turn-announcement-overlay').classList.add('hidden');
  clearRemoteChoiceHover();
  
  function handleAnimationDone() {
    window.onAnimationComplete = null;
    window.activeTimelineEvent = null;
    socket.emit('animation-complete');
    
    if (result.hasSpider) {
      showToast(`🕷️ Örümcek! ${result.hitSpiders.map(s => s.ownerName).join(', ')} tarafından konulmuş!`, 'error');
    }
    if (result.eliminated) showToast(`💀 Oyuncu elendi!`, 'error');
    if (result.winner) {
      if (window.pendingStateQueue.length > 0) {
        window.gameState = window.pendingStateQueue[window.pendingStateQueue.length - 1];
      }
      setTimeout(() => showGameOver(window.gameState), 1500);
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
      socket.emit('animation-complete');
      handleAnimationDone();
    }
  }, 20000);
});

// Başkası için bardak açıldı
socket.on('cup-flipped-for-other', (result) => {
  window.playerChoice = null;
  window.activePlayerChoice = null;
  window.activePlayerHasChosen = true;
  window.isWaitingForAnimation = true;
  window.pendingAnimationType = result.animationType || 'CLASSIC';
  
  if (turnAnnouncementTimer) { clearTimeout(turnAnnouncementTimer); turnAnnouncementTimer = null; }
  if (choiceOverlayTimer) { clearTimeout(choiceOverlayTimer); choiceOverlayTimer = null; }
  document.getElementById('choice-overlay').classList.add('hidden');
  document.getElementById('turn-announcement-overlay').classList.add('hidden');
  clearRemoteChoiceHover();
  
  function handleAnimationDone() {
    window.onAnimationComplete = null;
    window.activeTimelineEvent = null;
    socket.emit('animation-complete');
    
    if (result.hasSpider) {
      showToast(`🕷️ Örümcek! Başkasına açılan bardakta örümcek çıktı!`, 'error');
    }
    if (result.eliminated) showToast(`💀 Oyuncu elendi!`, 'error');
    if (result.winner) {
      if (window.pendingStateQueue.length > 0) {
        window.gameState = window.pendingStateQueue[window.pendingStateQueue.length - 1];
      }
      setTimeout(() => showGameOver(window.gameState), 1500);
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
      socket.emit('animation-complete');
      handleAnimationDone();
    }
  }, 20000);
});

// Kart çekildi
socket.on('card-drawn', (result) => {
  // playerChoice'u null yapma — kart modalı açıkken seçim overlay'i tekrar görünmesin
  window.activePlayerHasChosen = true;
  window.cardModalOpen = true; // Kart modalı açıldı
  document.getElementById('choice-overlay').classList.add('hidden');
  document.getElementById('turn-announcement-overlay').classList.add('hidden');
  // Timer'ları temizle — sıra duyurusu gösterilmesin
  if (turnAnnouncementTimer) { clearTimeout(turnAnnouncementTimer); turnAnnouncementTimer = null; }
  if (choiceOverlayTimer) { clearTimeout(choiceOverlayTimer); choiceOverlayTimer = null; }
  clearRemoteChoiceHover();

  // Kartı çeken kişi mi yoksa seyirci mi?
  const isMyCard = window.gameState && window.gameState.isMyTurn;
  showCardModal(result.card, result.effect, isMyCard);

  // pick-for-other kartı ise oyuncu seçim modalını göster
  if (result.card.id === 'pick-for-other' && result.otherPlayers && isMyCard) {
    // Kart modalı kapandığında oyuncu seçimi göster
    window.pendingPickForOther = result.otherPlayers;
  }
});

// Full Row sonucu
socket.on('full-row-result', (result) => {
  if (result && result.results) {
    window.pendingSequentialAnimation = result.results.map(r => r.cupIndex);
  }
  window.playerChoice = null;
  window.activePlayerChoice = null;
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
    socket.emit('animation-complete');
    
    const direction = result.isRow ? 'Satır' : 'Sütun';
    showToast(`📏 ${direction} ${result.rowOrCol + 1} açıldı! ${result.totalDamage > 0 ? `${result.totalDamage} hasar!` : 'Güvenli!'}`, result.totalDamage > 0 ? 'error' : 'success');
    
    if (result.eliminated) showToast(`💀 Oyuncu elendi!`, 'error');
    if (result.winner) {
      if (window.pendingStateQueue.length > 0) {
        window.gameState = window.pendingStateQueue[window.pendingStateQueue.length - 1];
      }
      setTimeout(() => showGameOver(window.gameState), 1500);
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
      socket.emit('animation-complete');
      handleFullRowDone();
    }
  }, 15000);
});

// Scan sonucu
socket.on('scan-result', (result) => {
  showToast(`🔍 Bu alanda ${result.spiderCount} örümcek var!`, 'info');
});

// 2×2 Blok sonucu
socket.on('block-2x2-result', (result) => {
  if (result && result.results) {
    window.pendingSequentialAnimation = result.results.map(r => r.cupIndex);
  }
  window.playerChoice = null;
  window.activePlayerChoice = null;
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
    socket.emit('animation-complete');

    showToast(`💣 2×2 blok açıldı! ${result.totalDamage > 0 ? `${result.totalDamage} hasar!` : 'Güvenli!'}`, result.totalDamage > 0 ? 'error' : 'success');
    
    if (result.eliminated) showToast(`💀 Oyuncu elendi!`, 'error');
    if (result.winner) {
      if (window.pendingStateQueue.length > 0) {
        window.gameState = window.pendingStateQueue[window.pendingStateQueue.length - 1];
      }
      setTimeout(() => showGameOver(window.gameState), 1500);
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
      socket.emit('animation-complete');
      handle2x2Done();
    }
  }, 15000);
});

// Başkası için bardak açıldı
socket.on('cup-flipped-for-other', (result) => {
  window.playerChoice = null;
  window.activePlayerChoice = null;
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
    socket.emit('animation-complete');

    if (result.hasSpider) {
      showToast(`🎯 ${result.targetPlayer.name} örümceğe denk geldi! ${result.damage} hasar!`, 'error');
    } else {
      showToast(`🎯 ${result.targetPlayer.name} güvende!`, 'success');
    }
    if (result.eliminated) showToast(`💀 ${result.targetPlayer.name} elendi!`, 'error');
    if (result.winner) {
      if (window.pendingStateQueue.length > 0) {
        window.gameState = window.pendingStateQueue[window.pendingStateQueue.length - 1];
      }
      setTimeout(() => showGameOver(window.gameState), 1500);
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
      socket.emit('animation-complete');
      handleForOtherDone();
    }
  }, 15000);
});

// Başkası için oyuncu seçildi
socket.on('pick-for-other-result', (result) => {
  showToast(`🎯 ${result.targetPlayer.name} için bardak seçiliyor!`, 'info');
  document.getElementById('player-pick-modal').classList.add('hidden');
});

// Kart modal
function showCardModal(card, effect, isMyCard) {
  const modal = document.getElementById('card-modal');
  document.getElementById('card-emoji').textContent = card.emoji;
  document.getElementById('card-name').textContent = card.name;
  document.getElementById('card-effect').textContent = effect;
  const face = modal.querySelector('.card-face');
  face.className = `card-face ${card.type === 'good' ? 'good' : 'bad'}`;

  const btnClose = document.getElementById('btn-close-card');
  const waitLabel = document.getElementById('card-wait-label');

  if (isMyCard) {
    // Kartı çeken kişi: Tamam butonunu göster
    btnClose.classList.remove('hidden');
    if (waitLabel) waitLabel.classList.add('hidden');
  } else {
    // Seyirci: Tamam butonunu gizle, bekleme yazısı göster
    btnClose.classList.add('hidden');
    if (waitLabel) waitLabel.classList.remove('hidden');
  }

  modal.classList.remove('hidden');
}

// Tamam butonuna tıklama — sadece kartı çeken kişi basabilir
document.getElementById('btn-close-card').addEventListener('click', () => {
  // Sunucuya bildir, sunucu herkese kapanma sinyali gönderecek
  socket.emit('card-acknowledged');
});

// Sunucudan kart modalı kapanma sinyali (herkese gelir)
socket.on('card-modal-close', () => {
  document.getElementById('card-modal').classList.add('hidden');
  window.cardModalOpen = false; // Kart modalı kapandı
  window.playerChoice = null; // Artık seçim sıfırlanabilir
  window.activePlayerChoice = null;

  // pick-for-other kartı bekliyor mu?
  if (window.pendingPickForOther) {
    showPlayerPickModal(window.pendingPickForOther);
    window.pendingPickForOther = null;
  }

  // Güncel state ile ekranı güncelle — sıra duyurusu burada gösterilecek
  if (window.gameState && window.gameState.phase === 'playing') {
    showGameScreen(window.gameState);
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
  // Animasyon kilitleri sıfırla
  window.isWaitingForAnimation = false;
  window.isAnimatingCup = false;
  window.pendingStateQueue = [];
  
  showScreen('screen-gameover');
  if (state.winner) {
    document.getElementById('winner-name').textContent = state.winner.name;
    document.getElementById('winner-name').style.color = state.winner.color;
  }
  spawnConfetti();

  const playAgainBtn = document.getElementById('btn-play-again');
  if (state.isHost) {
    playAgainBtn.classList.remove('hidden');
    playAgainBtn.style.pointerEvents = 'auto';
    playAgainBtn.style.position = 'relative';
    playAgainBtn.style.zIndex = '100';
  } else {
    playAgainBtn.classList.add('hidden');
  }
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

document.getElementById('btn-play-again').addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  console.log('🔄 Tekrar Oyna butonuna basıldı, socket connected:', socket.connected);
  if (!socket.connected) {
    showToast('Sunucu bağlantısı kopmuş, sayfa yenileniyor...', 'error');
    setTimeout(() => location.reload(), 1000);
    return;
  }
  socket.emit('play-again');
  console.log('🔄 play-again event gönderildi');
});

// --- HATA ---
socket.on('error-msg', ({ message }) => {
  showToast(message, 'error');
});

// --- İYİ KART ŞANSI GÖSTERGESI ---
function updateGoodCardChance(state) {
  const chanceEl = document.getElementById('good-card-chance');
  const valueEl = document.getElementById('good-chance-value');
  if (!chanceEl || !valueEl) return;

  const chance = state.goodCardChance != null ? state.goodCardChance : 52;
  valueEl.textContent = `%${chance}`;

  // Renk sınıfını güncelle
  chanceEl.classList.remove('chance-high', 'chance-mid', 'chance-low');
  if (chance >= 52) {
    chanceEl.classList.add('chance-high');
  } else if (chance >= 46) {
    chanceEl.classList.add('chance-mid');
  } else {
    chanceEl.classList.add('chance-low');
  }
}

// --- YARDIMCI ---
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
