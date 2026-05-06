// ======================================================
// 🕷️ ÖRÜMCEK RULETİ — Sunucu Taraflı Oyun Motoru
// Tüm oyun kararları burada yapılır (hile önleme)
// ======================================================

const CARD_TYPES = {
  // İyi kartlar
  SKIP_TURN:      { id: 'skip-turn',       name: 'Tur Geç',            emoji: '⏭️', type: 'good', requiresCupOpen: false },
  EXTRA_LIFE:     { id: 'extra-life',      name: 'Ekstra Can',         emoji: '❤️', type: 'good', requiresCupOpen: false },
  REVERSE:        { id: 'reverse',         name: 'Yön Değiştir',       emoji: '🔄', type: 'good', requiresCupOpen: false },
  SCAN_3X3:       { id: 'scan-3x3',        name: '3×3 Tarama',         emoji: '🔍', type: 'good', requiresCupOpen: false },
  PICK_FOR_OTHER: { id: 'pick-for-other',  name: 'Başkası İçin Seç',   emoji: '🎯', type: 'good', requiresCupOpen: false },
  // Kötü kartlar
  OPEN_2:         { id: 'open-2',          name: '2 Bardak Aç',        emoji: '💀', type: 'bad',  requiresCupOpen: true, cupsToOpen: 2 },
  OPEN_4:         { id: 'open-4',          name: '4 Bardak Aç',        emoji: '☠️', type: 'bad',  requiresCupOpen: true, cupsToOpen: 4 },
  FULL_ROW:       { id: 'full-row',        name: 'Satır/Sütun Aç',     emoji: '📏', type: 'bad',  requiresCupOpen: true },
  OPEN_2X2:       { id: 'open-2x2',        name: '2×2 Blok Aç',        emoji: '💣', type: 'bad',  requiresCupOpen: true },
};

// ======================================================
// DİNAMİK OLASILIK SİSTEMİ
// İyi kart gelince oran düşer, kötü gelince yükselir
// ======================================================

// İyi kartların kendi aralarındaki ağırlıkları (toplam 100)
const GOOD_CARD_WEIGHTS = [
  { card: CARD_TYPES.SKIP_TURN,      weight: 30 }, // %30 — yaygın
  { card: CARD_TYPES.REVERSE,        weight: 25 }, // %25
  { card: CARD_TYPES.EXTRA_LIFE,     weight: 5  }, // %5  — çok nadir, oyun başına maks 1 kez
  { card: CARD_TYPES.PICK_FOR_OTHER, weight: 22 }, // %22
  { card: CARD_TYPES.SCAN_3X3,       weight: 18 }, // %18
];

// Kötü kartların kendi aralarındaki ağırlıkları (toplam 100)
const BAD_CARD_WEIGHTS = [
  { card: CARD_TYPES.OPEN_2,    weight: 35 }, // %35 — yaygın
  { card: CARD_TYPES.OPEN_2X2,  weight: 25 }, // %25
  { card: CARD_TYPES.OPEN_4,    weight: 25 }, // %25
  { card: CARD_TYPES.FULL_ROW,  weight: 15 }, // %15 — nadir
];

// Ağırlıklı rastgele seçim
function weightedRandomPick(weightedItems) {
  const totalWeight = weightedItems.reduce((sum, item) => sum + item.weight, 0);
  let roll = Math.random() * totalWeight;
  for (const item of weightedItems) {
    roll -= item.weight;
    if (roll <= 0) return { ...item.card };
  }
  return { ...weightedItems[weightedItems.length - 1].card };
}

// Dinamik olasılıkla kart çek
// extraLifeUsed: true ise Ekstra Can kartı havuzdan çıkarılır
function drawDynamicCard(goodChance, extraLifeUsed) {
  const roll = Math.random() * 100;
  if (roll < goodChance) {
    // Ekstra Can zaten kullanıldıysa havuzdan çıkar
    const pool = extraLifeUsed
      ? GOOD_CARD_WEIGHTS.filter(w => w.card.id !== 'extra-life')
      : GOOD_CARD_WEIGHTS;
    return weightedRandomPick(pool);
  } else {
    return weightedRandomPick(BAD_CARD_WEIGHTS);
  }
}

function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Karışmayan karakterler (0/O, 1/I/L hariç)
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

// ======================================================
// OYUN ODASI SINIFI
// ======================================================
class GameRoom {
  constructor(roomCode, hostId, hostName) {
    this.roomCode = roomCode;
    this.hostId = hostId;
    this.phase = 'lobby'; // lobby | placing | playing | gameover
    this.players = [];
    this.cups = [];
    this.currentPlayerIndex = 0;
    this.turnDirection = 1; // 1 = saat yönü, -1 = ters
    this.goodCardChance = 52; // Dinamik iyi kart olasılığı (%)
    this.pendingAction = null; // { type: 'open-cups', remaining: N } | { type: 'full-row' } | { type: 'scan-3x3' } | { type: 'pick-for-other' } | { type: 'open-2x2' }
    this.scanResults = []; // { cupIndex, count } — herkesin gördüğü tarama sonuçları
    this.extraLifeUsed = false; // Ekstra Can kartı oyun başına sadece 1 kez gelebilir
    this.winner = null;
    this.pendingCardAcknowledge = null; // { playerId, advanceTurn } — Kartı onayla (Tamam) butonunu bekleme durumu

    // Oyuncu seçim durumu — bardak açma sadece seçim yapıldıktan sonra mümkün
    this.playerHasChosen = false; // Aktif oyuncu bardak/kart seçimi yaptı mı?

    // Animasyon kilidi — bardak açılırken yeni hamle yapılmasını engeller
    this.animationLock = false;
    this.animationLockTimer = null;

    this.addPlayer(hostId, hostName);
  }

  // --- ANİMASYON KİLİDİ ---

  lockAnimation(durationMs) {
    this.animationLock = true;
    // Önceki timer varsa temizle
    if (this.animationLockTimer) {
      clearTimeout(this.animationLockTimer);
    }
    // Güvenlik: Belirtilen süre sonunda kilidi otomatik aç
    this.animationLockTimer = setTimeout(() => {
      this.unlockAnimation();
    }, durationMs);
  }

  unlockAnimation() {
    this.animationLock = false;
    if (this.animationLockTimer) {
      clearTimeout(this.animationLockTimer);
      this.animationLockTimer = null;
    }
  }

  isLocked() {
    return this.animationLock;
  }

  // --- OYUNCU YÖNETİMİ ---

  addPlayer(playerId, playerName) {
    if (this.players.length >= 4) return { success: false, error: 'Oda dolu (maks 4 oyuncu)' };
    if (this.phase !== 'lobby') return { success: false, error: 'Oyun zaten başladı' };
    if (this.players.find(p => p.id === playerId)) return { success: false, error: 'Zaten odadasın' };

    const colors = ['#ff3366', '#00ff88', '#3388ff', '#ffaa00'];
    const playerIndex = this.players.length;

    this.players.push({
      id: playerId,
      name: playerName,
      health: 3,
      maxHealth: 3,
      spiders: [], // [cupIndex, cupIndex, cupIndex]
      placedCount: 0,
      eliminated: false,
      color: colors[playerIndex],
      index: playerIndex,
      voiceData: null,
      hasVoice: false,
    });

    return { success: true, playerIndex };
  }

  removePlayer(playerId) {
    const idx = this.players.findIndex(p => p.id === playerId);
    if (idx === -1) return;

    if (this.phase === 'lobby') {
      this.players.splice(idx, 1);
      // Re-index
      this.players.forEach((p, i) => { p.index = i; });
      // Host değişimi
      if (this.players.length > 0 && this.hostId === playerId) {
        this.hostId = this.players[0].id;
      }
    } else {
      // Oyun sırasında ayrılan oyuncu elenir
      this.players[idx].eliminated = true;
      this.players[idx].health = 0;
      
      // Bekleyen kart veya görev varsa ve ayrılan oyuncuya aitse temizle
      if (this.pendingCardAcknowledge && this.pendingCardAcknowledge.playerId === playerId) {
        this.pendingCardAcknowledge = null;
      }
      if (this.pendingAction && this.pendingAction.targetPlayerId === playerId) {
         // Eğer başkası için seçilen oyuncu ayrıldıysa
         this.pendingAction = null;
      }
      
      if (this.getCurrentPlayer() && this.getCurrentPlayer().id === playerId) {
        this.pendingAction = null; // Kendi sırasındayken ayrılırsa görevleri iptal et
        this.advanceTurn();
      }
    }
  }

  getPlayer(playerId) {
    return this.players.find(p => p.id === playerId);
  }

  getCurrentPlayer() {
    return this.players[this.currentPlayerIndex];
  }

  getAlivePlayers() {
    return this.players.filter(p => !p.eliminated);
  }

  // --- OYUN BAŞLATMA ---

  startGame() {
    if (this.players.length < 2) return { success: false, error: 'En az 2 oyuncu gerekli' };
    if (this.phase !== 'lobby') return { success: false, error: 'Oyun zaten başladı' };

    // 35 bardağı oluştur
    this.cups = [];
    for (let i = 0; i < 35; i++) {
      this.cups.push({
        index: i,
        row: Math.floor(i / 7),    // 0-4 (5 satır)
        col: i % 7,                 // 0-6 (7 sütun)
        isOpen: false,
        spiders: [], // [{ ownerId, ownerName, ownerColor }]
      });
    }

    // Dinamik olasılık sistemi (sabit deste yerine)
    this.goodCardChance = 52;

    // Yerleştirme aşamasına geç
    this.phase = 'placing';
    this.currentPlayerIndex = 0;
    this.turnDirection = 1;

    return { success: true };
  }

  // --- ÖRÜMCEK YERLEŞTİRME ---

  placeSpider(playerId, cupIndex) {
    if (this.phase !== 'placing') return { success: false, error: 'Yerleştirme aşamasında değilsin' };
    if (cupIndex < 0 || cupIndex >= 35) return { success: false, error: 'Geçersiz bardak' };

    const player = this.getPlayer(playerId);
    if (!player) return { success: false, error: 'Oyuncu bulunamadı' };
    if (player.placedCount >= 3) return { success: false, error: 'Zaten 3 örümcek yerleştirdin' };

    // Aynı bardağa aynı oyuncu birden fazla koyamaz
    if (player.spiders.includes(cupIndex)) {
      return { success: false, error: 'Bu bardağa zaten örümcek koydun' };
    }

    player.spiders.push(cupIndex);
    player.placedCount++;

    this.cups[cupIndex].spiders.push({
      ownerId: player.id,
      ownerName: player.name,
      ownerColor: player.color,
      voiceData: player.voiceData,
    });

    // Tüm oyuncular yerleştirdi mi kontrol et
    const allPlaced = this.players.every(p => p.placedCount >= 3);

    return {
      success: true,
      cupIndex,
      placedCount: player.placedCount,
      allPlaced,
    };
  }

  // Tüm oyuncular yerleştirdi → oyun aşamasına geç
  startPlayingPhase() {
    this.phase = 'playing';
    // Rastgele başlangıç oyuncusu
    this.currentPlayerIndex = Math.floor(Math.random() * this.players.length);
    return { currentPlayer: this.getCurrentPlayer() };
  }

  // --- BARDAK AÇMA ---

  flipCup(playerId, cupIndex) {
    if (this.phase !== 'playing') return { success: false, error: 'Oyun aşamasında değilsin' };
    if (this.isLocked()) return { success: false, error: 'Animasyon devam ediyor, bekle!' };

    // Oyuncu henüz seçim yapmadıysa VE bardak açmasını gerektiren pending action yoksa, engelle
    if (!this.playerHasChosen && !this.pendingAction) {
      return { success: false, error: 'Önce seçim yapmalısın (Bardak veya Ambalaj)' };
    }

    const currentPlayer = this.getCurrentPlayer();
    if (!currentPlayer || currentPlayer.id !== playerId) {
      return { success: false, error: 'Senin sıran değil' };
    }

    if (cupIndex < 0 || cupIndex >= 35) return { success: false, error: 'Geçersiz bardak' };
    if (this.cups[cupIndex].isOpen) return { success: false, error: 'Bu bardak zaten açık' };

    // Bardağı aç
    this.cups[cupIndex].isOpen = true;
    const spiders = this.cups[cupIndex].spiders;
    const hasSpider = spiders.length > 0;

    let damage = 0;
    let hitSpiders = [];

    if (hasSpider) {
      damage = spiders.length; // Aynı bardakta birden fazla örümcek olabilir
      hitSpiders = [...spiders];
      currentPlayer.health -= damage;
      if (currentPlayer.health < 0) currentPlayer.health = 0;
    }

    // Eleme kontrolü
    const eliminated = currentPlayer.health <= 0;
    if (eliminated) {
      currentPlayer.eliminated = true;
    }

    // Pending action kontrolü (2 bardak aç, 4 bardak aç kartı)
    let pendingComplete = false;
    if (this.pendingAction && this.pendingAction.type === 'open-cups') {
      this.pendingAction.remaining--;
      if (this.pendingAction.remaining <= 0 || eliminated) {
        pendingComplete = true;
        this.pendingAction = null;
      }
    } else {
      // Normal bardak açma — pending yok ise otomatik tamamlanır
      pendingComplete = true;
    }

    // Kazanan kontrolü
    const winner = this.checkWinner();

    // Sıra geçişi
    let nextPlayer = null;
    if (pendingComplete && !winner) {
      this.advanceTurn();
      nextPlayer = this.getCurrentPlayer();
    }

    return {
      success: true,
      cupIndex,
      hasSpider,
      hitSpiders,
      damage,
      playerHealth: currentPlayer.health,
      eliminated,
      pendingComplete,
      pendingRemaining: this.pendingAction ? this.pendingAction.remaining : 0,
      winner: winner ? { id: winner.id, name: winner.name, color: winner.color } : null,
      nextPlayer: nextPlayer ? { id: nextPlayer.id, name: nextPlayer.name, index: nextPlayer.index } : null,
      currentPlayerIndex: this.currentPlayerIndex,
    };
  }

  // Full Row — satır veya sütundaki tüm bardakları aç
  flipFullRow(playerId, cupIndex) {
    if (this.phase !== 'playing') return { success: false, error: 'Oyun aşamasında değilsin' };
    if (this.isLocked()) return { success: false, error: 'Animasyon devam ediyor, bekle!' };
    if (!this.pendingAction || this.pendingAction.type !== 'full-row') {
      return { success: false, error: 'Full Row kartın yok' };
    }

    const currentPlayer = this.getCurrentPlayer();
    if (!currentPlayer || currentPlayer.id !== playerId) {
      return { success: false, error: 'Senin sıran değil' };
    }

    const targetCup = this.cups[cupIndex];
    if (!targetCup) return { success: false, error: 'Geçersiz bardak' };

    // Satır ve sütundaki açılmamış bardak sayısını hesapla
    const row = targetCup.row;
    const col = targetCup.col;

    const rowCups = this.cups.filter(c => c.row === row && !c.isOpen);
    const colCups = this.cups.filter(c => c.col === col && !c.isOpen);

    // Az olan seçilir
    const selectedCups = rowCups.length <= colCups.length ? rowCups : colCups;
    const isRow = rowCups.length <= colCups.length;

    let totalDamage = 0;
    let results = [];
    let allHitSpiders = [];

    for (const cup of selectedCups) {
      cup.isOpen = true;
      const hasSpider = cup.spiders.length > 0;
      if (hasSpider) {
        totalDamage += cup.spiders.length;
        allHitSpiders.push(...cup.spiders);
      }
      results.push({
        cupIndex: cup.index,
        hasSpider,
        spiders: [...cup.spiders],
      });
    }

    // Hasar uygula
    currentPlayer.health -= totalDamage;
    if (currentPlayer.health < 0) currentPlayer.health = 0;

    const eliminated = currentPlayer.health <= 0;
    if (eliminated) {
      currentPlayer.eliminated = true;
    }

    this.pendingAction = null;

    // Kazanan kontrolü
    const winner = this.checkWinner();

    // Sıra geçişi
    let nextPlayer = null;
    if (!winner) {
      this.advanceTurn();
      nextPlayer = this.getCurrentPlayer();
    }

    return {
      success: true,
      isRow,
      rowOrCol: isRow ? row : col,
      results,
      totalDamage,
      playerHealth: currentPlayer.health,
      eliminated,
      winner: winner ? { id: winner.id, name: winner.name, color: winner.color } : null,
      nextPlayer: nextPlayer ? { id: nextPlayer.id, name: nextPlayer.name, index: nextPlayer.index } : null,
      currentPlayerIndex: this.currentPlayerIndex,
    };
  }

  // --- KART ÇEKME ---

  drawCard(playerId) {
    if (this.phase !== 'playing') return { success: false, error: 'Oyun aşamasında değilsin' };
    if (this.isLocked()) return { success: false, error: 'Animasyon devam ediyor, bekle!' };

    const currentPlayer = this.getCurrentPlayer();
    if (!currentPlayer || currentPlayer.id !== playerId) {
      return { success: false, error: 'Senin sıran değil' };
    }

    if (this.pendingAction) {
      return { success: false, error: 'Önce mevcut kartının etkisini tamamla' };
    }

    // Dinamik olasılıkla kart çek (Ekstra Can zaten geldiyse havuzdan düşer)
    const card = drawDynamicCard(this.goodCardChance, this.extraLifeUsed);

    // Olasılığı güncelle
    if (card.type === 'good') {
      this.goodCardChance = Math.max(40, this.goodCardChance - 2);
    } else {
      this.goodCardChance = Math.min(60, this.goodCardChance + 2);
    }

    let result = {
      success: true,
      card: { id: card.id, name: card.name, emoji: card.emoji, type: card.type },
      effect: null,
      nextPlayer: null,
      winner: null,
      currentPlayerIndex: this.currentPlayerIndex,
      goodCardChance: this.goodCardChance,
    };

    // Kart etkisini uygula
    switch (card.id) {
      case 'skip-turn':
        this.pendingCardAcknowledge = { playerId: playerId, advanceTurn: true };
        result.effect = 'Turun geçti!';
        break;

      case 'extra-life':
        currentPlayer.health++;
        this.extraLifeUsed = true; // Bir daha gelmesin
        result.effect = `+1 can! Şu an ${currentPlayer.health} ❤️`;
        this.pendingCardAcknowledge = { playerId: playerId, advanceTurn: true };
        break;

      case 'reverse':
        this.turnDirection *= -1;
        result.effect = `Yön değişti! ${this.turnDirection === 1 ? '→ Saat yönü' : '← Saat yönü tersi'}`;
        this.pendingCardAcknowledge = { playerId: playerId, advanceTurn: true };
        break;

      case 'scan-3x3':
        this.pendingAction = { type: 'scan-3x3' };
        this.pendingCardAcknowledge = { playerId: playerId, advanceTurn: false };
        result.effect = 'Bir bardak seç ve 3×3 alanı tara!';
        break;

      case 'pick-for-other':
        this.pendingAction = { type: 'pick-for-other' };
        this.pendingCardAcknowledge = { playerId: playerId, advanceTurn: false };
        result.effect = 'Bir oyuncu seç, onun için bardak açacaksın!';
        result.otherPlayers = this.getAlivePlayers()
          .filter(p => p.id !== playerId)
          .map(p => ({ id: p.id, name: p.name, color: p.color, index: p.index }));
        break;

      case 'open-2':
        this.pendingAction = { type: 'open-cups', remaining: 2 };
        this.pendingCardAcknowledge = { playerId: playerId, advanceTurn: false };
        result.effect = '2 bardak açmak zorundasın!';
        break;

      case 'open-4':
        this.pendingAction = { type: 'open-cups', remaining: 4 };
        this.pendingCardAcknowledge = { playerId: playerId, advanceTurn: false };
        result.effect = '4 bardak açmak zorundasın!';
        break;

      case 'full-row':
        this.pendingAction = { type: 'full-row' };
        this.pendingCardAcknowledge = { playerId: playerId, advanceTurn: false };
        result.effect = 'Bir bardağa tıkla — satır veya sütun açılacak!';
        break;

      case 'open-2x2':
        this.pendingAction = { type: 'open-2x2' };
        this.pendingCardAcknowledge = { playerId: playerId, advanceTurn: false };
        result.effect = 'Bir bardağa tıkla — 2×2 blok açılacak!';
        break;
    }

    result.playerHealth = currentPlayer.health;
    return result;
  }

  // --- KART ONAYLAMA ---
  acknowledgeCard(playerId) {
    if (!this.pendingCardAcknowledge) return { success: false, error: 'Onaylanacak kart yok' };
    if (this.pendingCardAcknowledge.playerId !== playerId) return { success: false, error: 'Senin kartın değil' };

    if (this.pendingCardAcknowledge.advanceTurn) {
      this.advanceTurn();
    }
    this.pendingCardAcknowledge = null;
    return { success: true };
  }

  // 3×3 Tarama — tıklanan bardak her zaman merkez, etrafındaki bardaklar taranır
  scan3x3(playerId, cupIndex) {
    if (this.isLocked()) return { success: false, error: 'Animasyon devam ediyor, bekle!' };
    if (!this.pendingAction || this.pendingAction.type !== 'scan-3x3') {
      return { success: false, error: 'Tarama kartın yok' };
    }

    const currentPlayer = this.getCurrentPlayer();
    if (!currentPlayer || currentPlayer.id !== playerId) {
      return { success: false, error: 'Senin sıran değil' };
    }

    const targetCup = this.cups[cupIndex];
    if (!targetCup) return { success: false, error: 'Geçersiz bardak' };

    const centerRow = targetCup.row;
    const centerCol = targetCup.col;

    // 3×3 alandaki örümcek sayısını hesapla (merkez = tıklanan bardak)
    let spiderCount = 0;
    for (let r = centerRow - 1; r <= centerRow + 1; r++) {
      for (let c = centerCol - 1; c <= centerCol + 1; c++) {
        if (r >= 0 && r < 5 && c >= 0 && c < 7) {
          const idx = r * 7 + c;
          if (!this.cups[idx].isOpen) {
            spiderCount += this.cups[idx].spiders.length;
          }
        }
      }
    }

    // Sonucu kaydet (herkes görecek)
    this.scanResults.push({ cupIndex, count: spiderCount });

    this.pendingAction = null;

    // Sıra geçer
    this.advanceTurn();
    const nextPlayer = this.getCurrentPlayer();

    return {
      success: true,
      cupIndex,
      spiderCount,
      nextPlayer: nextPlayer ? { id: nextPlayer.id, name: nextPlayer.name, index: nextPlayer.index } : null,
      currentPlayerIndex: this.currentPlayerIndex,
    };
  }

  // --- BAŞKASI İÇİN BARDAK SEÇ ---

  pickForOther(playerId, targetPlayerId) {
    if (this.isLocked()) return { success: false, error: 'Animasyon devam ediyor, bekle!' };
    if (!this.pendingAction || this.pendingAction.type !== 'pick-for-other') {
      return { success: false, error: 'Başkası için seçim kartın yok' };
    }

    const currentPlayer = this.getCurrentPlayer();
    if (!currentPlayer || currentPlayer.id !== playerId) {
      return { success: false, error: 'Senin sıran değil' };
    }

    const targetPlayer = this.getPlayer(targetPlayerId);
    if (!targetPlayer) return { success: false, error: 'Hedef oyuncu bulunamadı' };
    if (targetPlayer.id === playerId) return { success: false, error: 'Kendini seçemezsin' };
    if (targetPlayer.eliminated) return { success: false, error: 'Elenmiş oyuncuyu seçemezsin' };

    // Hedef oyuncu belirlendi, şimdi bardak seçimi yapılacak
    this.pendingAction = {
      type: 'open-cups-for-other',
      remaining: 1,
      targetPlayerId: targetPlayerId,
      targetPlayerName: targetPlayer.name,
    };

    return {
      success: true,
      targetPlayer: { id: targetPlayer.id, name: targetPlayer.name, color: targetPlayer.color },
      effect: `${targetPlayer.name} için bir bardak seç!`,
    };
  }

  // Başkası için bardak açma
  flipCupForOther(playerId, cupIndex) {
    if (this.isLocked()) return { success: false, error: 'Animasyon devam ediyor, bekle!' };
    if (!this.pendingAction || this.pendingAction.type !== 'open-cups-for-other') {
      return { success: false, error: 'Başkası için seçim modunda değilsin' };
    }

    const currentPlayer = this.getCurrentPlayer();
    if (!currentPlayer || currentPlayer.id !== playerId) {
      return { success: false, error: 'Senin sıran değil' };
    }

    if (cupIndex < 0 || cupIndex >= 35) return { success: false, error: 'Geçersiz bardak' };
    if (this.cups[cupIndex].isOpen) return { success: false, error: 'Bu bardak zaten açık' };

    const targetPlayer = this.getPlayer(this.pendingAction.targetPlayerId);
    if (!targetPlayer) return { success: false, error: 'Hedef oyuncu bulunamadı' };

    // Bardağı aç
    this.cups[cupIndex].isOpen = true;
    const spiders = this.cups[cupIndex].spiders;
    const hasSpider = spiders.length > 0;

    let damage = 0;
    let hitSpiders = [];

    if (hasSpider) {
      damage = spiders.length;
      hitSpiders = [...spiders];
      // Hasar HEDEF oyuncuya gider
      targetPlayer.health -= damage;
      if (targetPlayer.health < 0) targetPlayer.health = 0;
    }

    const eliminated = targetPlayer.health <= 0;
    if (eliminated) {
      targetPlayer.eliminated = true;
    }

    this.pendingAction = null;

    const winner = this.checkWinner();
    let nextPlayer = null;
    if (!winner) {
      this.advanceTurn();
      nextPlayer = this.getCurrentPlayer();
    }

    return {
      success: true,
      cupIndex,
      hasSpider,
      hitSpiders,
      damage,
      targetPlayer: { id: targetPlayer.id, name: targetPlayer.name, color: targetPlayer.color },
      targetPlayerHealth: targetPlayer.health,
      eliminated,
      winner: winner ? { id: winner.id, name: winner.name, color: winner.color } : null,
      nextPlayer: nextPlayer ? { id: nextPlayer.id, name: nextPlayer.name, index: nextPlayer.index } : null,
      currentPlayerIndex: this.currentPlayerIndex,
    };
  }

  // --- 2×2 BLOK AÇMA ---
  // Tıklanan bardağı içeren en iyi 2×2 bloğu bulur (en çok açılmamış bardağa sahip olan)

  flip2x2(playerId, cupIndex) {
    if (this.phase !== 'playing') return { success: false, error: 'Oyun aşamasında değilsin' };
    if (this.isLocked()) return { success: false, error: 'Animasyon devam ediyor, bekle!' };
    if (!this.pendingAction || this.pendingAction.type !== 'open-2x2') {
      return { success: false, error: '2×2 kartın yok' };
    }

    const currentPlayer = this.getCurrentPlayer();
    if (!currentPlayer || currentPlayer.id !== playerId) {
      return { success: false, error: 'Senin sıran değil' };
    }

    const targetCup = this.cups[cupIndex];
    if (!targetCup) return { success: false, error: 'Geçersiz bardak' };

    const clickedRow = targetCup.row;
    const clickedCol = targetCup.col;

    // Tıklanan bardağı içeren tüm olası 2×2 bloklarının sol-üst köşelerini bul
    // Bir 2×2 blok (topRow, topCol) köşesinden başlar ve (topRow+1, topCol+1) köşesinde biter
    // Tıklanan bardak bu bloğun içinde olmalı: topRow <= clickedRow <= topRow+1 VE topCol <= clickedCol <= topCol+1
    const possibleOrigins = [];
    for (let dr = 0; dr <= 1; dr++) {
      for (let dc = 0; dc <= 1; dc++) {
        const topRow = clickedRow - dr;
        const topCol = clickedCol - dc;
        // Sınır kontrolü: sol-üst köşe geçerli mi ve blok tahtaya sığıyor mu?
        if (topRow >= 0 && topRow + 1 <= 4 && topCol >= 0 && topCol + 1 <= 6) {
          possibleOrigins.push({ topRow, topCol });
        }
      }
    }

    // Her olası blok için açılmamış bardak sayısını hesapla, en iyisini seç
    let bestBlock = null;
    let bestUnopenedCount = -1;

    for (const origin of possibleOrigins) {
      const cupsInBlock = [];
      let unopenedCount = 0;
      for (let r = origin.topRow; r <= origin.topRow + 1; r++) {
        for (let c = origin.topCol; c <= origin.topCol + 1; c++) {
          const idx = r * 7 + c;
          cupsInBlock.push(this.cups[idx]);
          if (!this.cups[idx].isOpen) {
            unopenedCount++;
          }
        }
      }
      if (unopenedCount > bestUnopenedCount) {
        bestUnopenedCount = unopenedCount;
        bestBlock = cupsInBlock;
      }
    }

    // Sadece açılmamış bardakları aç
    const blockCups = bestBlock.filter(c => !c.isOpen);

    if (blockCups.length === 0) {
      return { success: false, error: 'Bu alanda açılacak bardak yok' };
    }

    let totalDamage = 0;
    let results = [];
    let allHitSpiders = [];

    for (const cup of blockCups) {
      cup.isOpen = true;
      const hasSpider = cup.spiders.length > 0;
      if (hasSpider) {
        totalDamage += cup.spiders.length;
        allHitSpiders.push(...cup.spiders);
      }
      results.push({
        cupIndex: cup.index,
        hasSpider,
        spiders: [...cup.spiders],
      });
    }

    currentPlayer.health -= totalDamage;
    if (currentPlayer.health < 0) currentPlayer.health = 0;

    const eliminated = currentPlayer.health <= 0;
    if (eliminated) {
      currentPlayer.eliminated = true;
    }

    this.pendingAction = null;

    const winner = this.checkWinner();
    let nextPlayer = null;
    if (!winner) {
      this.advanceTurn();
      nextPlayer = this.getCurrentPlayer();
    }

    return {
      success: true,
      results,
      totalDamage,
      playerHealth: currentPlayer.health,
      eliminated,
      winner: winner ? { id: winner.id, name: winner.name, color: winner.color } : null,
      nextPlayer: nextPlayer ? { id: nextPlayer.id, name: nextPlayer.name, index: nextPlayer.index } : null,
      currentPlayerIndex: this.currentPlayerIndex,
    };
  }

  // --- TUR YÖNETİMİ ---

  advanceTurn() {
    const alive = this.getAlivePlayers();
    if (alive.length <= 1) return;

    // Yeni tur başlarken seçim durumunu sıfırla
    this.playerHasChosen = false;

    let safety = 0;
    do {
      this.currentPlayerIndex += this.turnDirection;
      // Wrap around
      if (this.currentPlayerIndex >= this.players.length) {
        this.currentPlayerIndex = 0;
      } else if (this.currentPlayerIndex < 0) {
        this.currentPlayerIndex = this.players.length - 1;
      }
      safety++;
    } while (this.players[this.currentPlayerIndex].eliminated && safety < 10);
  }

  checkWinner() {
    const alive = this.getAlivePlayers();
    if (alive.length === 1) {
      this.phase = 'gameover';
      this.winner = alive[0];
      return alive[0];
    }
    // Tüm bardaklar açıldıysa da en çok canı kalan kazanır
    const allOpen = this.cups.every(c => c.isOpen);
    if (allOpen && alive.length > 0) {
      this.phase = 'gameover';
      const winner = alive.reduce((a, b) => a.health > b.health ? a : b);
      this.winner = winner;
      return winner;
    }
    return null;
  }

  returnToLobby() {
    this.phase = 'lobby';
    this.cups = [];
    this.currentPlayerIndex = 0;
    this.turnDirection = 1;
    this.goodCardChance = 52;
    this.pendingAction = null;
    this.scanResults = [];
    this.extraLifeUsed = false;
    this.winner = null;
    this.pendingCardAcknowledge = null;
    this.playerHasChosen = false;

    // Reset players
    this.players.forEach(p => {
      p.health = 3;
      p.spiders = [];
      p.placedCount = 0;
      p.eliminated = false;
    });

    return { success: true };
  }

  // --- DURUM GETİRME (Filtrelenmiş) ---

  getStateForPlayer(playerId) {
    const player = this.getPlayer(playerId);
    const currentPlayer = this.getCurrentPlayer();

    return {
      roomCode: this.roomCode,
      phase: this.phase,
      hostId: this.hostId,
      players: this.players.map(p => ({
        id: p.id,
        name: p.name,
        health: p.health,
        maxHealth: p.maxHealth,
        eliminated: p.eliminated,
        color: p.color,
        index: p.index,
        placedCount: p.placedCount,
        isCurrentPlayer: currentPlayer ? p.id === currentPlayer.id : false,
        hasVoice: p.hasVoice,
      })),
      cups: this.cups.map(c => ({
        index: c.index,
        row: c.row,
        col: c.col,
        isOpen: c.isOpen,
        // Açık bardakların örümceklerini göster, kapalıları gizle
        spiders: c.isOpen ? c.spiders : [],
        hasSpider: c.isOpen ? c.spiders.length > 0 : undefined,
      })),
      currentPlayerIndex: this.currentPlayerIndex,
      turnDirection: this.turnDirection,
      pendingAction: this.pendingAction,
      pendingCardAcknowledge: this.pendingCardAcknowledge ? {
        playerId: this.pendingCardAcknowledge.playerId,
        advanceTurn: this.pendingCardAcknowledge.advanceTurn,
      } : null,
      scanResults: this.scanResults,
      winner: this.winner ? { id: this.winner.id, name: this.winner.name, color: this.winner.color } : null,
      myId: playerId,
      isMyTurn: currentPlayer ? currentPlayer.id === playerId : false,
      isHost: this.hostId === playerId,
      goodCardChance: this.goodCardChance,
    };
  }
}

module.exports = { GameRoom, generateRoomCode, CARD_TYPES };
