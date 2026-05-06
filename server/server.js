// ======================================================
// 🕷️ ÖRÜMCEK RULETİ — Express + Socket.io Sunucusu
// ======================================================

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { GameRoom, generateRoomCode } = require('./game-logic');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
});

// Statik dosyaları sun (public/ klasörü)
app.use(express.static(path.join(__dirname, '..', 'public')));

// Aktif odalar
const rooms = new Map(); // roomCode → GameRoom

// Socket bağlantısına oyuncu bilgisi ekle
const socketToRoom = new Map(); // socketId → { roomCode, playerId }

// Animasyon süreleri (ms) — sadece timeline referans için
const ANIMATION_DURATIONS = {
  CUP_FLIP: 5500,
  CUP_FLIP_SPIDER: 6500,
  FULL_ROW: 6500,
  FULL_ROW_SPIDER: 7500,
  CARD_DRAWN: 500,
  TURN_CHANGE: 2500,
};

// ======================================================
// SOCKET.IO OLAYLARI
// ======================================================

io.on('connection', (socket) => {
  console.log(`🔌 Bağlandı: ${socket.id}`);

  // --- ODA OLUŞTUR ---
  socket.on('create-room', ({ playerName }) => {
    let roomCode;
    do {
      roomCode = generateRoomCode();
    } while (rooms.has(roomCode));

    const room = new GameRoom(roomCode, socket.id, playerName);
    rooms.set(roomCode, room);
    socketToRoom.set(socket.id, { roomCode, playerId: socket.id });

    socket.join(roomCode);

    socket.emit('room-created', {
      roomCode,
      state: room.getStateForPlayer(socket.id),
    });

    console.log(`🏠 Oda oluşturuldu: ${roomCode} (Host: ${playerName})`);
  });

  // --- ODAYA KATIL ---
  socket.on('join-room', ({ roomCode, playerName }) => {
    const code = roomCode.toUpperCase().trim();
    const room = rooms.get(code);

    if (!room) {
      socket.emit('error-msg', { message: 'Oda bulunamadı! Kodu kontrol et.' });
      return;
    }

    const result = room.addPlayer(socket.id, playerName);
    if (!result.success) {
      socket.emit('error-msg', { message: result.error });
      return;
    }

    socketToRoom.set(socket.id, { roomCode: code, playerId: socket.id });
    socket.join(code);

    // Odadaki herkese güncel durumu gönder
    broadcastState(code);

    console.log(`👤 ${playerName} odaya katıldı: ${code}`);
  });

  // --- ODADAN AYRIL ---
  socket.on('leave-room', () => {
    const info = socketToRoom.get(socket.id);
    if (!info) {
      console.log(`[DEBUG] leave-room: socketToRoom bilgisi bulunamadı: ${socket.id}`);
      return;
    }

    const roomCode = info.roomCode;
    const room = rooms.get(roomCode);
    if (!room) {
      console.log(`[DEBUG] leave-room: oda bulunamadı: ${roomCode}`);
      return;
    }

    console.log(`🚪 Oyuncu ayrılıyor: ${socket.id} (Oda: ${roomCode}, Oyuncu sayısı: ${room.players.length})`);

    // Önce oyuncuyu odadan çıkar
    room.removePlayer(socket.id);
    socketToRoom.delete(socket.id);
    socket.leave(roomCode);

    // Oda boşsa sil, değilse kalan oyunculara güncel durumu gönder
    if (room.players.length === 0) {
      rooms.delete(roomCode);
      console.log(`🗑️ Oda silindi: ${roomCode}`);
    } else {
      console.log(`[DEBUG] leave-room: kalan oyuncular: ${room.players.map(p => p.name).join(', ')}`);
      broadcastState(roomCode);
    }
  });

  // --- SES KAYDET ---
  socket.on('save-voice', ({ audioData, filterType }) => {
    const info = socketToRoom.get(socket.id);
    if (!info) return;

    const room = rooms.get(info.roomCode);
    if (!room) return;

    const player = room.getPlayer(socket.id);
    if (player) {
      player.voiceData = { audioData, filterType };
      player.hasVoice = true;
      broadcastState(info.roomCode);
      console.log(`🎙️ Ses kaydedildi: ${player.name} (Filtre: ${filterType})`);
    }
  });

  // --- OYUNCU AT (sadece host) ---
  socket.on('kick-player', ({ targetPlayerId }) => {
    const info = socketToRoom.get(socket.id);
    if (!info) {
      console.log(`[DEBUG] kick-player: socketToRoom bilgisi bulunamadı: ${socket.id}`);
      return;
    }

    const roomCode = info.roomCode;
    const room = rooms.get(roomCode);
    if (!room) {
      console.log(`[DEBUG] kick-player: oda bulunamadı: ${roomCode}`);
      return;
    }

    // Sadece host atabilir
    if (room.hostId !== socket.id) {
      socket.emit('error-msg', { message: 'Sadece oda sahibi oyuncu atabilir' });
      return;
    }

    // Sadece lobi aşamasında atma yapılabilir
    if (room.phase !== 'lobby') {
      socket.emit('error-msg', { message: 'Oyun sırasında oyuncu atılamaz' });
      return;
    }

    // Kendini atamaz
    if (targetPlayerId === socket.id) {
      socket.emit('error-msg', { message: 'Kendini atamazsın' });
      return;
    }

    const targetPlayer = room.getPlayer(targetPlayerId);
    if (!targetPlayer) {
      console.log(`[DEBUG] kick-player: hedef oyuncu bulunamadı: ${targetPlayerId}`);
      console.log(`[DEBUG] kick-player: mevcut oyuncular: ${room.players.map(p => p.id).join(', ')}`);
      socket.emit('error-msg', { message: 'Oyuncu bulunamadı' });
      return;
    }

    const playerName = targetPlayer.name;
    console.log(`❌ Oyuncu atılıyor: ${playerName} (${targetPlayerId}) — Oda: ${roomCode}`);

    // ÖNCE atılan oyuncuya bildirim gönder (henüz odada)
    const targetSocket = io.sockets.sockets.get(targetPlayerId);
    if (targetSocket) {
      targetSocket.emit('kicked');
      console.log(`[DEBUG] kick-player: 'kicked' event gönderildi: ${targetPlayerId}`);
    } else {
      console.log(`[DEBUG] kick-player: hedef socket bulunamadı: ${targetPlayerId}`);
    }

    // Oyuncuyu odadan çıkar
    room.removePlayer(targetPlayerId);
    socketToRoom.delete(targetPlayerId);
    if (targetSocket) {
      targetSocket.leave(roomCode);
    }

    // Kalan oyunculara bildir
    io.to(roomCode).emit('player-kicked', { playerName });
    broadcastState(roomCode);

    console.log(`✅ ${playerName} lobiden atıldı (Oda: ${roomCode}, Kalan: ${room.players.length})`);
  });

  // --- OYUNU BAŞLAT (sadece host) ---
  socket.on('start-game', () => {
    const info = socketToRoom.get(socket.id);
    if (!info) return;

    const room = rooms.get(info.roomCode);
    if (!room) return;

    if (room.hostId !== socket.id) {
      socket.emit('error-msg', { message: 'Sadece oda sahibi oyunu başlatabilir' });
      return;
    }

    const result = room.startGame();
    if (!result.success) {
      socket.emit('error-msg', { message: result.error });
      return;
    }

    broadcastState(info.roomCode);
    console.log(`🎮 Oyun başladı: ${info.roomCode}`);
  });

  // --- YENİDEN OYNA (sadece host) ---
  socket.on('play-again', () => {
    console.log(`🔄 play-again event alındı: socket=${socket.id}`);
    const info = socketToRoom.get(socket.id);
    if (!info) {
      console.log('🔄 play-again: socketToRoom bulunamadı');
      return;
    }

    const room = rooms.get(info.roomCode);
    if (!room) {
      console.log('🔄 play-again: room bulunamadı');
      return;
    }

    if (room.hostId !== socket.id) {
      console.log(`🔄 play-again: host değil. hostId=${room.hostId}, socketId=${socket.id}`);
      socket.emit('error-msg', { message: 'Sadece oda sahibi yeniden başlatabilir' });
      return;
    }

    console.log(`🔄 returnToLobby çağrılıyor: ${info.roomCode}`);
    room.returnToLobby();
    broadcastState(info.roomCode);
    console.log(`🔄 Oda lobiye döndü: ${info.roomCode}`);
  });

  // --- ÖRÜMCEK YERLEŞTİR ---
  socket.on('place-spider', ({ cupIndex }) => {
    const info = socketToRoom.get(socket.id);
    if (!info) return;

    const room = rooms.get(info.roomCode);
    if (!room) return;

    const result = room.placeSpider(socket.id, cupIndex);
    if (!result.success) {
      socket.emit('error-msg', { message: result.error });
      return;
    }

    // Sadece bu oyuncuya yerleştirme onayı
    socket.emit('spider-placed', {
      cupIndex: result.cupIndex,
      placedCount: result.placedCount,
    });

    // Tüm oyuncular yerleştirdiyse
    if (result.allPlaced) {
      const playResult = room.startPlayingPhase();
      io.to(info.roomCode).emit('all-placed', {
        currentPlayer: {
          id: playResult.currentPlayer.id,
          name: playResult.currentPlayer.name,
          index: playResult.currentPlayer.index,
        },
      });

      // Kısa bir gecikme sonrası oyun durumunu gönder (flash animasyonu için)
      setTimeout(() => {
        broadcastState(info.roomCode);
      }, 100);
    } else {
      // Diğer oyunculara kaç kişi yerleştirdi bilgisi
      broadcastPlacementProgress(info.roomCode);
    }
  });

  // --- BARDAK AÇ ---
  socket.on('flip-cup', ({ cupIndex }) => {
    const info = socketToRoom.get(socket.id);
    if (!info) return;

    const room = rooms.get(info.roomCode);
    if (!room) return;

    // Full Row pending action varsa oraya yönlendir
    if (room.pendingAction && room.pendingAction.type === 'full-row') {
      const result = room.flipFullRow(socket.id, cupIndex);
      if (!result.success) {
        socket.emit('error-msg', { message: result.error });
        return;
      }

      const hasDamage = result.totalDamage > 0;
      const duration = hasDamage ? ANIMATION_DURATIONS.FULL_ROW_SPIDER : ANIMATION_DURATIONS.FULL_ROW;
      io.to(info.roomCode).emit('timeline-event', {
        type: 'full-row',
        serverTime: Date.now(),
        duration,
        data: { result, cupIndices: result.results.map(r => r.cupIndex) },
      });
      io.to(info.roomCode).emit('full-row-result', result);
      room.lockAnimation(duration);
      broadcastState(info.roomCode);
      return;
    }

    // 2×2 blok pending action varsa oraya yönlendir
    if (room.pendingAction && room.pendingAction.type === 'open-2x2') {
      const result = room.flip2x2(socket.id, cupIndex);
      if (!result.success) {
        socket.emit('error-msg', { message: result.error });
        return;
      }

      const hasDamage = result.totalDamage > 0;
      const duration = hasDamage ? ANIMATION_DURATIONS.FULL_ROW_SPIDER : ANIMATION_DURATIONS.FULL_ROW;
      io.to(info.roomCode).emit('timeline-event', {
        type: 'block-2x2',
        serverTime: Date.now(),
        duration,
        data: { result, cupIndices: result.results.map(r => r.cupIndex) },
      });
      io.to(info.roomCode).emit('block-2x2-result', result);
      room.lockAnimation(duration);
      broadcastState(info.roomCode);
      return;
    }

    // 3×3 tarama pending action varsa oraya yönlendir
    if (room.pendingAction && room.pendingAction.type === 'scan-3x3') {
      const result = room.scan3x3(socket.id, cupIndex);
      if (!result.success) {
        socket.emit('error-msg', { message: result.error });
        return;
      }
      io.to(info.roomCode).emit('scan-result', result);
      broadcastState(info.roomCode);
      return;
    }

    // Başkası için bardak açma pending action varsa oraya yönlendir
    if (room.pendingAction && room.pendingAction.type === 'open-cups-for-other') {
      const result = room.flipCupForOther(socket.id, cupIndex);
      if (!result.success) {
        socket.emit('error-msg', { message: result.error });
        return;
      }

      const animInfo = getAnimationTypeAndDuration(result.hasSpider);
      result.animationType = animInfo.animationType;

      io.to(info.roomCode).emit('timeline-event', {
        type: 'cup-flip-for-other',
        serverTime: Date.now(),
        duration: animInfo.duration,
        data: { result, cupIndex },
      });
      io.to(info.roomCode).emit('cup-flipped-for-other', result);
      room.lockAnimation(animInfo.duration);
      broadcastState(info.roomCode);
      return;
    }

    const result = room.flipCup(socket.id, cupIndex);
    if (!result.success) {
      socket.emit('error-msg', { message: result.error });
      return;
    }

    const animInfo = getAnimationTypeAndDuration(result.hasSpider);
    result.animationType = animInfo.animationType;

    io.to(info.roomCode).emit('timeline-event', {
      type: 'cup-flip',
      serverTime: Date.now(),
      duration: animInfo.duration,
      data: { result, cupIndex },
    });
    io.to(info.roomCode).emit('cup-flipped', result);
    room.lockAnimation(animInfo.duration);
    broadcastState(info.roomCode);
  });

  // --- BAŞKASI İÇİN OYUNCU SEÇ ---
  socket.on('pick-for-other', ({ targetPlayerId }) => {
    const info = socketToRoom.get(socket.id);
    if (!info) return;

    const room = rooms.get(info.roomCode);
    if (!room) return;

    const result = room.pickForOther(socket.id, targetPlayerId);
    if (!result.success) {
      socket.emit('error-msg', { message: result.error });
      return;
    }

    io.to(info.roomCode).emit('pick-for-other-result', result);
    broadcastState(info.roomCode);
  });

  // --- KART ÇEK ---
  socket.on('draw-card', () => {
    const info = socketToRoom.get(socket.id);
    if (!info) return;

    const room = rooms.get(info.roomCode);
    if (!room) return;

    const result = room.drawCard(socket.id);
    if (!result.success) {
      socket.emit('error-msg', { message: result.error });
      return;
    }

    io.to(info.roomCode).emit('card-drawn', result);
    // pendingCardAcknowledge durumunu istemcilere bildir
    broadcastState(info.roomCode);
  });

  // --- BARDAK HOVER BROADCAST ---
  socket.on('cup-hover', ({ cupIndex }) => {
    const info = socketToRoom.get(socket.id);
    if (!info) return;
    socket.to(info.roomCode).emit('cup-hover', { cupIndex });
  });

  // --- SEÇİM HOVER BROADCAST ---
  socket.on('choice-hover', ({ choice }) => {
    const info = socketToRoom.get(socket.id);
    if (!info) return;
    socket.to(info.roomCode).emit('choice-hover', { choice });
  });

  // --- OYUNCU SEÇİM YAPTI BROADCAST ---
  socket.on('player-chose', ({ choice }) => {
    const info = socketToRoom.get(socket.id);
    if (!info) return;
    const room = rooms.get(info.roomCode);
    if (!room) return;
    if (room.isLocked()) return; // Animasyon sırasında seçim yayını engelle
    
    // Sadece sırası olan oyuncu seçim yapabilir
    const currentPlayer = room.getCurrentPlayer();
    if (currentPlayer && currentPlayer.id === socket.id) {
      room.playerHasChosen = true;
    }
    
    socket.to(info.roomCode).emit('player-chose', { choice });
  });

  // --- KART ONAYLANDI (sadece kartı çeken oyuncu "Tamam" basabilir) ---
  socket.on('card-acknowledged', () => {
    const info = socketToRoom.get(socket.id);
    if (!info) return;
    const room = rooms.get(info.roomCode);
    if (!room) return;

    // Sadece sırası olan oyuncu veya kartı çeken oyuncu onaylayabilir
    const result = room.acknowledgeCard(socket.id);
    if (!result.success) {
      console.log(`[DEBUG] Acknowledge failed for ${socket.id}: ${result.error}`);
      socket.emit('error-msg', { message: `Hata: ${result.error}` });
      return;
    }

    // Herkese modalı kapat sinyali gönder
    io.to(info.roomCode).emit('card-modal-close');
    broadcastState(info.roomCode);
    console.log(`📦 Kart onaylandı: ${info.roomCode}`);
  });

  // --- ANİMASYON TAMAMLANDI (İstemciden) ---
  socket.on('animation-complete', () => {
    const info = socketToRoom.get(socket.id);
    if (!info) return;
    const room = rooms.get(info.roomCode);
    if (room) {
      room.unlockAnimation();
      console.log(`🔓 Animasyon kilidi açıldı: ${info.roomCode}`);
    }
  });

  // --- BAĞLANTI KESİLMESİ ---
  socket.on('disconnect', () => {
    const info = socketToRoom.get(socket.id);
    if (info) {
      const room = rooms.get(info.roomCode);
      if (room) {
        room.removePlayer(socket.id);

        // Oda boşsa sil
        if (room.players.length === 0) {
          rooms.delete(info.roomCode);
          console.log(`🗑️ Oda silindi: ${info.roomCode}`);
        } else {
          broadcastState(info.roomCode);
        }
      }
      socketToRoom.delete(socket.id);
    }
    console.log(`❌ Bağlantı kesildi: ${socket.id}`);
  });
});

// ======================================================
// YARDIMCI FONKSİYONLAR
// ======================================================

function getAnimationTypeAndDuration(hasSpider) {
  let animationType;
  if (hasSpider) {
    const roll = Math.random();
    // Olasılıklar eski dengeli haline getirildi
    if (roll < 0.16) animationType = 'CLASSIC';
    else if (roll < 0.33) animationType = 'SLOW';
    else if (roll < 0.50) animationType = 'CLASSIC_JUMPSCARE_DELAY';
    else if (roll < 0.66) animationType = 'SLOW_JUMPSCARE_DELAY';
    else if (roll < 0.83) animationType = 'CLASSIC_JUMPSCARE_INSTANT';
    else animationType = 'SLOW_JUMPSCARE_INSTANT';
  } else {
    // Boş bardaklar için oran yarı yarıya
    animationType = Math.random() < 0.5 ? 'CLASSIC' : 'SLOW';
  }

  const isSlowAnim = animationType.startsWith('SLOW');
  const isDelayedJumpscare = animationType.includes('DELAY');
  const isInstantJumpscare = animationType.includes('INSTANT');
  
  // Klasik 1.5s, Yavaş 4.5s (3 katı)
  let duration = isSlowAnim ? 4500 : 1500;
  duration += 500;
  
  if (hasSpider) {
    if (isDelayedJumpscare) {
      duration += 1000 + 2500;
    } else if (isInstantJumpscare) {
      duration += 2500;
    } else {
      duration += 3500;
    }
  } else {
    duration += 1500;
  }
  
  duration += 1500; // Güvenlik marjı

  return { animationType, duration };
}

function broadcastState(roomCode) {
  const room = rooms.get(roomCode);
  if (!room) return;

  // Her oyuncuya kendi filtrelenmiş durumunu gönder
  for (const player of room.players) {
    const playerSocket = io.sockets.sockets.get(player.id);
    if (playerSocket) {
      const state = room.getStateForPlayer(player.id);
      state.serverTime = Date.now();
      playerSocket.emit('game-state', state);
    }
  }
}

function broadcastPlacementProgress(roomCode) {
  const room = rooms.get(roomCode);
  if (!room) return;

  const progress = room.players.map(p => ({
    id: p.id,
    name: p.name,
    ready: p.placedCount >= 3,
  }));

  io.to(roomCode).emit('placement-progress', { progress });
}

// ======================================================
// SUNUCUYU BAŞLAT
// ======================================================

const os = require('os');

function getLocalIPs() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      // IPv4 ve internal olmayan adresleri al
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push({ name, address: iface.address });
      }
    }
  }
  return ips;
}

const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0'; // Tüm ağ arayüzlerinden dinle

server.listen(PORT, HOST, () => {
  const localIPs = getLocalIPs();

  console.log(`\n🕷️ ═══════════════════════════════════════`);
  console.log(`   ÖRÜMCEK RULETİ SUNUCUSU AKTİF!`);
  console.log(`   Dinlenen adres: ${HOST}:${PORT}`);
  console.log(`🕷️ ═══════════════════════════════════════`);
  console.log(`\n   📍 Erişim adresleri:`);
  console.log(`   ▸ Yerel:    http://localhost:${PORT}`);
  localIPs.forEach(ip => {
    console.log(`   ▸ Ağ (${ip.name}): http://${ip.address}:${PORT}`);
  });
  console.log(`\n   💡 Aynı ağdaki cihazlar yukarıdaki "Ağ" adreslerini kullanabilir.`);
  console.log(`   💡 İnternet erişimi için port yönlendirme (port forwarding) yapın`);
  console.log(`      veya ngrok/cloudflared gibi tünel servisleri kullanın.`);
  console.log(`🕷️ ═══════════════════════════════════════\n`);
});
