// ======================================================
// 🕷️ ÖRÜMCEK RULETİ — Three.js 3D Oyun Motoru
// ======================================================

window.isAnimatingCup = false;
window.animatingCupCount = 0; // Aynı anda kaç bardak animasyonu oynuyor
window.isIntroAnimationPlayed = false;

// Bardak hover broadcast
let lastEmittedHoverCup = -1; // Son yayınlanan hover bardak index'i
window.remoteCupHover = -1; // Diğer oyuncudan gelen hover bilgisi
let lastRemoteCupHover = -1; // Önceki uzak hover (eski rengi geri koymak için)

// Uzaktan gelen bardak hover'ını anında sahneye uygula
function applyRemoteCupHover(cupIndex) {
    if (!cups || cups.length === 0) return;
    
    // Tüm bardakların vurgusunu kaldır
    cups.forEach(cup => {
        if (!cup.userData.isOpen && !cup.userData.isAnimating && !cup.userData.isPlaced) {
            cup.material = cupMaterial;
            cup.position.y = 3;
        }
    });
    
    // Yeni hover'ı uygula
    if (cupIndex >= 0) {
        highlightCupAndArea(cupIndex);
    }
    
    lastRemoteCupHover = cupIndex;
}

function highlightCupAndArea(hoveredIndex) {
    if (hoveredIndex < 0 || hoveredIndex >= cups.length) return;
    const hoveredCup = cups[hoveredIndex];
    if (hoveredCup.userData.isOpen || hoveredCup.userData.isAnimating) return;

    hoveredCup.material = cupHighlightMaterial;
    hoveredCup.position.y = 4;
    
    if (window.gameState && window.gameState.phase === 'playing' && window.gameState.pendingAction) {
        if (window.gameState.pendingAction.type === 'full-row') {
            const row = hoveredCup.userData.row;
            const col = hoveredCup.userData.col;
            let rowCount = 0, colCount = 0;
            const rowCups = [], colCups = [];
            
            cups.forEach(c => {
                if (c.userData.row === row && !c.userData.isOpen) { rowCount++; rowCups.push(c); }
                if (c.userData.col === col && !c.userData.isOpen) { colCount++; colCups.push(c); }
            });
            
            const selected = rowCount <= colCount ? rowCups : colCups;
            selected.forEach(c => {
                c.material = cupHighlightMaterial;
                if (!c.userData.isOpen) c.position.y = 4;
            });
        }
        else if (window.gameState.pendingAction.type === 'open-2x2') {
            // Sunucudaki aynı mantık: tıklanan bardağı içeren en iyi 2×2 bloğu bul
            const clickedRow = hoveredCup.userData.row;
            const clickedCol = hoveredCup.userData.col;
            
            const possibleOrigins = [];
            for (let dr = 0; dr <= 1; dr++) {
                for (let dc = 0; dc <= 1; dc++) {
                    const topRow = clickedRow - dr;
                    const topCol = clickedCol - dc;
                    if (topRow >= 0 && topRow + 1 <= 4 && topCol >= 0 && topCol + 1 <= 6) {
                        possibleOrigins.push({ topRow, topCol });
                    }
                }
            }
            
            let bestBlock = null;
            let bestUnopenedCount = -1;
            
            for (const origin of possibleOrigins) {
                const cupsInBlock = [];
                let unopenedCount = 0;
                for (let r = origin.topRow; r <= origin.topRow + 1; r++) {
                    for (let c = origin.topCol; c <= origin.topCol + 1; c++) {
                        const idx = r * 7 + c;
                        cupsInBlock.push(cups[idx]);
                        if (!cups[idx].userData.isOpen) {
                            unopenedCount++;
                        }
                    }
                }
                if (unopenedCount > bestUnopenedCount) {
                    bestUnopenedCount = unopenedCount;
                    bestBlock = cupsInBlock;
                }
            }
            
            if (bestBlock) {
                bestBlock.forEach(c => {
                    if (!c.userData.isOpen) {
                        c.material = cupHighlightMaterial;
                        c.position.y = 4;
                    }
                });
            }
        }
        else if (window.gameState.pendingAction.type === 'scan-3x3') {
            // 3×3 tarama önizleme: tıklanan bardak merkez, etrafındaki bardakları göster
            const centerRow = hoveredCup.userData.row;
            const centerCol = hoveredCup.userData.col;
            
            for (let r = centerRow - 1; r <= centerRow + 1; r++) {
                for (let c = centerCol - 1; c <= centerCol + 1; c++) {
                    if (r >= 0 && r < 5 && c >= 0 && c < 7) {
                        const idx = r * 7 + c;
                        if (cups[idx] && !cups[idx].userData.isOpen) {
                            cups[idx].material = cupHighlightMaterial;
                            cups[idx].position.y = 4;
                        }
                    }
                }
            }
        }
    }
}

let scene, camera, renderer, raycaster, mouse;
let table, cups = [];
let spiderModels = []; // Örümcek mesh'leri

// Kamera hedefleri (Yumuşak geçiş için)
const CAM_GAME_POS = new THREE.Vector3(0, 45, 25); // Masanın tamamını gösterecek uzaklık ve biraz daha karşıdan
const CAM_GAME_LOOK = new THREE.Vector3(0, 0, 0);

// Karşıdan bakış açısı (Bardaklar düşerken, sıra duyurusunda ve seçim ekranında)
const CAM_FRONT_POS = new THREE.Vector3(0, 24, 60); // Biraz daha uzaktan
const CAM_FRONT_LOOK = new THREE.Vector3(0, 2, 0);

let targetCamPos = new THREE.Vector3().copy(CAM_FRONT_POS);
let targetCamLook = new THREE.Vector3().copy(CAM_FRONT_LOOK);
let currentCamLook = new THREE.Vector3().copy(CAM_FRONT_LOOK);
window.cameraLerpFactor = 0.04;

// Bardak materyalleri
const cupMaterial = new THREE.MeshPhongMaterial({
  color: 0xff1a1a, // Kırmızı
  shininess: 80,
  specular: 0x888888,
});

const cupOpenMaterial = new THREE.MeshPhongMaterial({
  color: 0xff1a1a,
  shininess: 80,
  specular: 0x888888,
  transparent: true,
  opacity: 0.3,
});

const cupHighlightMaterial = new THREE.MeshPhongMaterial({
  color: 0xffcc00, // Altın sarısı (hover)
  shininess: 100,
});

const cupPlacedMaterial = new THREE.MeshPhongMaterial({
  color: 0x44cc66, // Yeşil (yerleştirildi)
  shininess: 100,
  emissive: 0x113311,
});

// Sahneyi Başlat
function init3D() {
  const container = document.getElementById('three-container');

  // Sahne ve Kamera
  scene = new THREE.Scene();
  // Koyu arka plan
  scene.background = new THREE.Color(0x0a0505);
  // Sis (derinlik hissi)
  scene.fog = new THREE.FogExp2(0x0a0505, 0.015);

  camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 1000);
  // Kamerayı başlangıç pozisyonuna ayarla
  camera.position.copy(targetCamPos);
  camera.lookAt(currentCamLook);

  // Renderer
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  // Işıklar
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.3);
  scene.add(ambientLight);

  const spotLight = new THREE.SpotLight(0xffaa88, 1.0); // Işık şiddeti biraz kısıldı
  spotLight.position.set(0, 80, 10); // Daha yukarı taşındı ki patlama yapmasın
  spotLight.angle = Math.PI / 4;
  spotLight.penumbra = 0.5;
  spotLight.castShadow = true;
  spotLight.shadow.mapSize.width = 2048;
  spotLight.shadow.mapSize.height = 2048;
  scene.add(spotLight);

  const pointLight = new THREE.PointLight(0xff3333, 0.3, 100); // Ortam ışığı da kısıldı ve yükseltildi
  pointLight.position.set(0, 40, 0);
  scene.add(pointLight);

  // Masa Oluştur
  createTable();

  // Bardakları Oluştur
  createCups();

  // Raycaster (Tıklama algılama)
  raycaster = new THREE.Raycaster();
  mouse = new THREE.Vector2();

  window.addEventListener('resize', onWindowResize);
  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('click', onMouseClick);

  animate();
}

function createTable() {
  // Zemin (Floor)
  const floorGeom = new THREE.PlaneGeometry(300, 300);
  const floorMat = new THREE.MeshPhongMaterial({
    color: 0x080605, // Çok koyu ahşap/zemin
    roughness: 1.0,
  });
  const floor = new THREE.Mesh(floorGeom, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -15; // Masanın alt hizası
  floor.receiveShadow = true;
  scene.add(floor);

  // Arka Duvar (Wall)
  const wallGeom = new THREE.PlaneGeometry(300, 200);
  const wallMat = new THREE.MeshPhongMaterial({
    color: 0x050302, // Zifiri karanlık arka duvar
    roughness: 1.0,
  });
  const wall = new THREE.Mesh(wallGeom, wallMat);
  wall.position.z = -50; // Masanın arkasında
  wall.position.y = 50;
  wall.receiveShadow = true;
  scene.add(wall);

  // Masa Gövdesi (Kutu/Kasa Görünümü)
  const baseGeom = new THREE.BoxGeometry(43, 13, 28);
  const baseMat = new THREE.MeshPhongMaterial({
    color: 0x1a0f0a, // Koyu ahşap kasa
    roughness: 0.9,
  });
  const base = new THREE.Mesh(baseGeom, baseMat);
  base.position.y = -8.5; // Zeminle masa yüzeyi arası
  base.castShadow = true;
  base.receiveShadow = true;
  scene.add(base);

  // Masa Yüzeyi
  const tableGeom = new THREE.BoxGeometry(45, 3, 30);
  const tableMat = new THREE.MeshPhongMaterial({
    color: 0x3d1f11, // Ana ahşap yüzey
    roughness: 0.8,
  });
  table = new THREE.Mesh(tableGeom, tableMat);
  table.position.y = -1.5;
  table.receiveShadow = true;
  table.castShadow = true;
  scene.add(table);

  // Masa Kenarlığı (Çerçeve)
  const borderGeom = new THREE.BoxGeometry(47, 4, 32);
  const borderMat = new THREE.MeshPhongMaterial({
    color: 0x1a0a05, // Daha koyu ahşap kenarlık
  });
  const border = new THREE.Mesh(borderGeom, borderMat);
  border.position.y = -2;
  border.receiveShadow = true;
  border.castShadow = true;
  scene.add(border);
}

function createCups() {
  cups = []; // Temizle
  const rows = 5;
  const cols = 7;
  const spacingX = 6.0;
  const spacingZ = 5.5;
  const startX = -((cols - 1) * spacingX) / 2;
  const startZ = -((rows - 1) * spacingZ) / 2;

  // Bardak Geometrisi (Ters duran bardak: Altı geniş, üstü dar silindir)
  // RadiusTop (fiziksel alt), RadiusBottom (fiziksel dudak kısmı)
  const cupGeom = new THREE.CylinderGeometry(1.8, 2.6, 6, 32);
  
  for (let i = 0; i < 35; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;

    const cupMesh = new THREE.Mesh(cupGeom, cupMaterial);
    // Animasyonla düşecekleri için başlangıçta görünmez ve çok yukarıda
    cupMesh.position.set(startX + c * spacingX, 100, startZ + r * spacingZ);
    cupMesh.visible = false;
    cupMesh.castShadow = true;
    cupMesh.receiveShadow = true;

    // Özel veriler ekle
    cupMesh.userData = {
      index: i,
      row: r,
      col: c,
      isOpen: false,
      isPlaced: false, // Yerleştirme aşaması için
      isIntroAnimating: false,
    };

    scene.add(cupMesh);
    cups.push(cupMesh);
  }
}

function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function onMouseMove(event) {
  // Sadece aktif oyunda veya yerleştirme ekranındayken
  if (!window.gameState || (window.gameState.phase !== 'placing' && window.gameState.phase !== 'playing')) return;
  
  // Animasyon sırasında hover işlemlerini engelle (pozisyon/renk bozulmasını önler)
  if (window.isAnimatingCup) return;

  mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
  mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

  raycaster.setFromCamera(mouse, camera);

  // Normal renklere döndür (Açık veya seçili olmayanlar)
  cups.forEach(cup => {
    if (cup.userData.isOpen) {
      cup.material = cupOpenMaterial;
      cup.position.y = 1.5;
    } else if (cup.userData.isPlaced) {
      cup.material = cupPlacedMaterial;
    } else {
      cup.material = cupMaterial;
      cup.position.y = 3;
    }
  });

  // Uzaktan gelen bardak hover'ini uygula (seyirci mod)
  if (window.remoteCupHover >= 0 && window.gameState.phase === 'playing' && !window.gameState.isMyTurn) {
    highlightCupAndArea(window.remoteCupHover);
  }

  // Kesişim kontrolü (Sadece benim sıramsa veya yerleştirme aşamasındaysam)
  if (window.gameState.phase === 'placing') {
    const intersects = raycaster.intersectObjects(cups);
    let hoveredIndex = -1;
    
    if (intersects.length > 0) {
      const hoveredCup = intersects[0].object;
      hoveredIndex = hoveredCup.userData.index;
      highlightCupAndArea(hoveredIndex);
    }
  } else if (window.gameState.phase === 'playing' && window.gameState.isMyTurn) {
    // Bardak hover sadece seçim yapıldıysa veya pendingAction varsa aktif
    const hasCupPendingAction = window.gameState.pendingAction && (
      window.gameState.pendingAction.type === 'open-cups' ||
      window.gameState.pendingAction.type === 'full-row' ||
      window.gameState.pendingAction.type === 'open-2x2' ||
      window.gameState.pendingAction.type === 'scan-3x3' ||
      window.gameState.pendingAction.type === 'open-cups-for-other'
    );
    
    if (window.playerChoice === 'cup' || hasCupPendingAction) {
      const intersects = raycaster.intersectObjects(cups);
      let hoveredIndex = -1;
      
      if (intersects.length > 0) {
        const hoveredCup = intersects[0].object;
        hoveredIndex = hoveredCup.userData.index;
        highlightCupAndArea(hoveredIndex);
      }
      
      // Bardak hover değiştiyse sunucuya gönder
      if (hoveredIndex !== lastEmittedHoverCup) {
        lastEmittedHoverCup = hoveredIndex;
        if (typeof socket !== 'undefined') {
          socket.emit('cup-hover', { cupIndex: hoveredIndex });
        } else if (window.gameSocket) {
          window.gameSocket.emit('cup-hover', { cupIndex: hoveredIndex });
        }
      }
    }
  }
}

function onMouseClick(event) {
  if (!window.gameState) return;
  
  // UI elemanlarına tıklandıysa (butonlar, modaller vb.) 3D sahneye tıklamayı yoksay.
  const target = event.target;
  if (target.closest('.choice-overlay, .card-modal, .btn, .choice-btn, .placing-header, .players-bar, .turn-info, .action-bar, .placement-progress, .lobby-container, .waiting-container, .gameover-container, .player-pick-modal')) return;
  // Animasyon sırasında tıklamayı engelle
  if (window.isAnimatingCup) return;

  // Tıklama anında mouse pozisyonunu güncelle
  mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
  mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

  raycaster.setFromCamera(mouse, camera);
  const intersects = raycaster.intersectObjects(cups);
  
  if (intersects.length > 0) {
    const clickedCup = intersects[0].object;
    const idx = clickedCup.userData.index;

    if (window.gameState.phase === 'placing') {
      if (window.placedSpiders.length >= 3) { showToast('Zaten 3 örümcek yerleştirdin!', 'error'); return; }
      if (window.placedSpiders.includes(idx)) { showToast('Bu bardağa zaten koydun!', 'error'); return; }
      socket.emit('place-spider', { cupIndex: idx });
    } 
    else if (window.gameState.phase === 'playing') {
      if (!window.gameState.isMyTurn) return;
      if (clickedCup.userData.isOpen) return; // Açık olana tıklanmaz
      
      // Bardak tıklanabilmesi için:
      // 1) Oyuncu seçim menüsünden "Bardak" seçmiş olmalı (playerChoice === 'cup')
      // 2) VEYA aktif bir pendingAction bardak açmayı gerektirmeli
      const hasCupPendingAction = window.gameState.pendingAction && (
        window.gameState.pendingAction.type === 'open-cups' ||
        window.gameState.pendingAction.type === 'full-row' ||
        window.gameState.pendingAction.type === 'open-2x2' ||
        window.gameState.pendingAction.type === 'scan-3x3' ||
        window.gameState.pendingAction.type === 'open-cups-for-other'
      );
      
      if (window.playerChoice !== 'cup' && !hasCupPendingAction) {
        // Henüz seçim yapılmadı veya kart seçildi — bardak açılamaz
        return;
      }
      
      socket.emit('flip-cup', { cupIndex: idx });
    }
  }
}

function animate() {
  requestAnimationFrame(animate);
  
  // Örümcek animasyonları (zıplama vb.) eklenebilir
  spiderModels.forEach(spider => {
      spider.rotation.y += 0.05;
  });

  // Yumuşak kamera geçişi (lerp)
  camera.position.lerp(targetCamPos, window.cameraLerpFactor);
  currentCamLook.lerp(targetCamLook, window.cameraLerpFactor);
  camera.lookAt(currentCamLook);

  renderer.render(scene, camera);
}

// --- APP.JS İLE İLETİŞİM İÇİN FONKSİYONLAR ---

// Oyun durumu değiştiğinde 3D sahneyi güncelle
function update3DScene(state) {
  if (!scene) init3D();
  
  const container = document.getElementById('three-container');
  // Sadece yerleştirme, oyun ve bitiş ekranında 3D sahneyi göster
  if (state.phase === 'placing' || state.phase === 'playing' || state.phase === 'gameover') {
      container.style.display = 'block';
      container.style.visibility = 'visible';
      if (container.querySelector('canvas')) {
          container.querySelector('canvas').style.display = 'block';
      }
  } else {
      container.style.display = 'none';
      container.style.visibility = 'hidden';
      // Her ihtimale karşı canvas'ı da gizle
      if (container.querySelector('canvas')) {
          container.querySelector('canvas').style.display = 'none';
      }
  }

  if (state.phase === 'placing' && !window.isIntroAnimationPlayed) {
      window.isIntroAnimationPlayed = true;
      playIntroAnimation();
  }

  // Kamera açısını belirle
  // Animasyon sırasındaysak kamera değişikliklerini atla
  if (!window.isAnimatingCup) {
      // Artık sadece TOP VIEW (klasik bakış açısı) kullanıyoruz.
      // FRONT VIEW sadece ilk açılıştaki bardak düşme animasyonunda kullanılıyor.
      targetCamPos.copy(CAM_GAME_POS);
      targetCamLook.copy(CAM_GAME_LOOK);
  }

  // Bardakların durumunu senkronize et
  const newlyOpened = [];
  state.cups.forEach((cupData, i) => {
    const cupMesh = cups[i];
    const wasOpen = cupMesh.userData.isOpen;
    cupMesh.userData.isOpen = cupData.isOpen;
    
    if (cupData.isOpen) {
      if (!wasOpen) {
          // Yeni açıldı
          newlyOpened.push({ mesh: cupMesh, data: cupData });
      } else if (!cupMesh.userData.isAnimating && !cupMesh.userData.isIntroAnimating) {
          // Daha önceden açıktı ve animasyonu yok, bardağı gizle
          cupMesh.visible = false;
          // Örümceği yeniden oluşturma — sadece animasyon sırasında gösterilir
      }
    } else {
      // Kapalıysa normal göster
      cupMesh.material = cupMaterial;
      // Eğer şu an titremiyorsa pozisyonunu ayarla
      if (!cupMesh.userData.isAnimating && !cupMesh.userData.isIntroAnimating) {
          cupMesh.position.y = 3;
          cupMesh.rotation.set(0, 0, 0); 
          cupMesh.visible = true;
      }
    }
  });

  if (newlyOpened.length > 0) {
      if (window.pendingSequentialAnimation && window.pendingSequentialAnimation.length > 0) {
          const order = window.pendingSequentialAnimation;
          newlyOpened.sort((a, b) => order.indexOf(a.data.index) - order.indexOf(b.data.index));
          animateSequentialCups(newlyOpened);
          window.pendingSequentialAnimation = null;
      } else {
          newlyOpened.forEach(item => {
              animateCupOpening(item.mesh, item.data);
          });
      }
  }

  // Bütün bardakların isPlaced durumunu sıfırla ki oyuna geçince yeşil kalmasınlar
  cups.forEach(c => c.userData.isPlaced = false);

  // Benim yerleştirdiğim örümcekleri (placing phase) vurgula
  if (state.phase === 'placing') {
      window.placedSpiders.forEach(idx => {
          if (cups[idx]) {
              cups[idx].userData.isPlaced = true;
              cups[idx].material = cupPlacedMaterial;
          }
      });
  }
}

function playIntroAnimation() {
  window.isAnimatingCup = true;
  
  // Kamerayı ön taraftaki açıya (başlangıç açısına) anında geri getir
  targetCamPos.copy(CAM_FRONT_POS);
  targetCamLook.copy(CAM_FRONT_LOOK);
  currentCamLook.copy(CAM_FRONT_LOOK);
  if (camera) {
    camera.position.copy(CAM_FRONT_POS);
    camera.lookAt(CAM_FRONT_LOOK);
  }

  const cols = 7;
  const rows = 5;
  
  let delay = 0;
  let activeAnimations = 0;
  
  // Sağdan sola sütunlar, yukarıdan aşağı satırlar
  for (let c = cols - 1; c >= 0; c--) {
    for (let r = 0; r < rows; r++) {
      const idx = r * cols + c;
      const cupMesh = cups[idx];
      if (!cupMesh) continue;
      
      cupMesh.userData.isIntroAnimating = true;
      cupMesh.position.y = 100; // Çok yukarıdan başla
      cupMesh.visible = false;
      
      activeAnimations++;
      
      setTimeout(() => {
        cupMesh.visible = true; // Düşmeye başladığı an görünür olsun
        animateCupDrop(cupMesh, () => {
          activeAnimations--;
          if (activeAnimations === 0) {
            window.isAnimatingCup = false;
            // Bardaklar düştükten sonra direkt ilk (klasik) bakış açısına dön
            targetCamPos.copy(CAM_GAME_POS);
            targetCamLook.copy(CAM_GAME_LOOK);
            if (window.gameState) {
                update3DScene(window.gameState);
            }
          }
        });
      }, delay);
      
      delay += 134; // Toplamda tam 5 saniye sürecek şekilde dalga aralığı
    }
  }
}

function animateCupDrop(cupMesh, onComplete) {
  const dropDuration = 450; // ms (düşüş süresi oldukça hızlandırıldı)
  const startTime = Date.now();
  const startY = 100;
  const targetY = 3;
  
  // Başlangıçta hafif rastgele dönüklük
  const startRotX = (Math.random() - 0.5) * 0.5;
  const startRotZ = (Math.random() - 0.5) * 0.5;
  cupMesh.rotation.set(startRotX, 0, startRotZ);
  
  function dropAnim() {
    const elapsed = Date.now() - startTime;
    if (elapsed < dropDuration) {
      const t = elapsed / dropDuration;
      let yOffset;
      
      if (t < 0.7) {
        // Hızlı düşüş (easeInQuad) - Gerçekçi yerçekimi
        let p = t / 0.7;
        yOffset = 1 - (p * p); // 1'den 0'a iniyor
        cupMesh.position.y = targetY + (startY - targetY) * yOffset;
        
        // Motion Blur İllüzyonu (Düşerken ince ve uzun olur)
        let stretch = 1 + p * 0.4; // 1.0 -> 1.4
        let squash = 1 - p * 0.2;  // 1.0 -> 0.8
        cupMesh.scale.set(squash, stretch, squash);
        
      } else if (t < 0.9) {
        // Küçük sekme (yukarı) ve yere çarpma (squash)
        let p = (t - 0.7) / 0.2;
        let bounceHeight = 0.03; // Çok ufak %3'lük sekme
        yOffset = bounceHeight * (1 - Math.pow(p * 2 - 1, 2));
        cupMesh.position.y = targetY + (startY - targetY) * yOffset;
        
        // Çarpma anı ezilmesi
        if (p < 0.3) {
            let p2 = p / 0.3;
            let currentStretch = 1.4 - 0.6 * p2; // 1.4 -> 0.8
            let currentSquash = 0.8 + 0.4 * p2;  // 0.8 -> 1.2
            cupMesh.scale.set(currentSquash, currentStretch, currentSquash);
        } else {
            // Normale yumuşak dönüş
            cupMesh.scale.lerp(new THREE.Vector3(1, 1, 1), 0.2);
        }
      } else {
        // İkinci mini sekme ve tam oturma
        let p = (t - 0.9) / 0.1;
        let bounceHeight = 0.008;
        yOffset = bounceHeight * (1 - Math.pow(p * 2 - 1, 2));
        cupMesh.position.y = targetY + (startY - targetY) * yOffset;
        cupMesh.scale.lerp(new THREE.Vector3(1, 1, 1), 0.3);
      }
      
      // Rotasyonu yere inene kadar (t=0.7) sıfırla
      let rotP = Math.min(t / 0.7, 1.0);
      cupMesh.rotation.x = startRotX * (1 - Math.pow(rotP, 2));
      cupMesh.rotation.z = startRotZ * (1 - Math.pow(rotP, 2));
      
      requestAnimationFrame(dropAnim);
    } else {
      cupMesh.position.y = targetY;
      cupMesh.rotation.set(0, 0, 0); // Tam düz
      cupMesh.scale.set(1, 1, 1);    // Tam boyut
      cupMesh.userData.isIntroAnimating = false;
      if (onComplete) onComplete();
    }
  }
  dropAnim();
}

function animateCupOpening(cupMesh, cupData) {
    cupMesh.userData.isAnimating = true;
    window.animatingCupCount++;
    
    const isFirstAnimation = !window.isAnimatingCup;
    window.isAnimatingCup = true;

    // ========================================
    // ANİMASYON VARYANTI — SUNUCUDAN GELİR
    // ========================================
    // Sunucu belirler, herkes aynı animasyonu görür
    // 'CLASSIC'         — 1.5sn zoom + titreme + açılış
    // 'SLOW'            — 3sn zoom + titreme + açılış (klasiğin yavaş versiyonu)
    // 'SLOW_JUMPSCARE'  — 3sn zoom + açılış (boş) + gecikme + jumpscare
    // 'FAST_JUMPSCARE'  — 1.5sn zoom + açılış + anında jumpscare
    
    var animationType = window.pendingAnimationType || 'CLASSIC';
    window.pendingAnimationType = null; // Kullandıktan sonra sıfırla
    
    console.log('[3D] Bardak animasyon tipi:', animationType, '| Örümcek:', cupData.hasSpider);

    // Hedef kamerayı bardağa doğru zoom yapacak şekilde ayarla
    // SLOW ve CLASSIC aynı zoom hedefini kullanır — sadece süre farklı
    const cupPos = cupMesh.position.clone();
    
    // Sadece tek bardak açılıyorsa zoom yap
    if (isFirstAnimation && window.animatingCupCount === 1) {
        var zoomPos = new THREE.Vector3(cupPos.x, cupPos.y + 12, cupPos.z + 10);
        targetCamPos.copy(zoomPos);
        targetCamLook.copy(cupPos);
        
        // Yavaş animasyonsa kameranın hedefe gitme hızını (lerp) çok daha yavaşlat
        if (animationType.startsWith('SLOW')) {
            window.cameraLerpFactor = 0.008; // Yavaşça süzülerek (4.5 saniyede) yaklaşır
        } else {
            window.cameraLerpFactor = 0.04; // Klasik hızlı yaklaşma
        }
    }

    // Titreme (shake) süresi animasyon tipine göre değişir
    // SLOW klasiğin 3 katı süresinde (4.5 sn)
    var zoomDuration;
    if (animationType.startsWith('SLOW')) {
        zoomDuration = 4500; // 4.5 saniye (klasiğin 3 katı)
    } else {
        zoomDuration = 1500; // 1.5 saniye (klasik)
    }

    const startTime = Date.now();
    const startY = cupMesh.position.y;
    const startX = cupMesh.position.x;
    const startZ = cupMesh.position.z;
    const currentAnimType = animationType; // closure için

    function shakeAnimation() {
        const elapsed = Date.now() - startTime;
        if (elapsed < zoomDuration) {
            // Titreme giderek artar — klasik ve yavaş aynı davranış, sadece süre farklı
            const intensity = 0.1 + (elapsed / zoomDuration) * 0.4;
            cupMesh.position.x = startX + (Math.random() - 0.5) * intensity;
            cupMesh.position.z = startZ + (Math.random() - 0.5) * intensity;
            requestAnimationFrame(shakeAnimation);
        } else {
            // Titreme bitti, bardağı düzelt
            cupMesh.position.x = startX;
            cupMesh.position.z = startZ;
            
            // Animasyon tipine göre farklı açılış davranışı
            if (currentAnimType.includes('JUMPSCARE')) {
                launchCupForJumpscare(cupMesh, cupData, currentAnimType);
            } else {
                launchCup(cupMesh, cupData);
            }
        }
    }

    shakeAnimation();
}

// 2×2 blok için kamera zoom'unu bloğun merkezine odakla
function zoomToBlockCenter(cupIndices) {
    if (!cupIndices || cupIndices.length === 0) return;
    
    // Tüm bardakların pozisyonlarının ortalamasını al
    let avgX = 0, avgY = 0, avgZ = 0;
    let count = 0;
    cupIndices.forEach(function(idx) {
        if (cups[idx]) {
            avgX += cups[idx].position.x;
            avgY += cups[idx].position.y;
            avgZ += cups[idx].position.z;
            count++;
        }
    });
    if (count === 0) return;
    avgX /= count;
    avgY /= count;
    avgZ /= count;
    
    const center = new THREE.Vector3(avgX, avgY, avgZ);
    // Geniş bakış açısı — bloktaki tüm bardakları rahatça görecek kadar yukarı ve uzak
    const zoomPos = new THREE.Vector3(center.x, center.y + 24, center.z + 18);
    targetCamPos.copy(zoomPos);
    targetCamLook.copy(center);
}

function animateSequentialCups(cupsList) {
    if (cupsList.length === 0) return;
    
    window.isAnimatingCup = true;
    window.animatingCupCount += cupsList.length;

    // 2×2 blok mu kontrol et — eğer öyleyse bloğun merkezine zoom yap
    const is2x2Block = cupsList.length <= 4 && window.gameState && 
        window.gameState.pendingAction === null; // pendingAction zaten temizlenmiş olacak
    
    if (cupsList.length <= 4 && cupsList.length >= 2) {
        // Blok açılışı olabilir — tüm bardakların merkezine zoom
        const allIndices = cupsList.map(function(item) { return item.data.index; });
        zoomToBlockCenter(allIndices);
    }

    // Her 600ms'de bir bardağı başlat
    cupsList.forEach(function(item, idx) {
        setTimeout(function() {
            // 5+ bardak varsa (full-row gibi) her bardağa ayrı zoom yap
            if (cupsList.length >= 5) {
                const cupPos = item.mesh.position.clone();
                const zoomPos = new THREE.Vector3(cupPos.x, cupPos.y + 12, cupPos.z + 10);
                targetCamPos.copy(zoomPos);
                targetCamLook.copy(cupPos);
            }
            // 2-4 bardak (2x2 blok gibi) için merkez zoom zaten yapıldı, her bardağa ayrı zoom yapma
            
            animateCupOpeningFast(item.mesh, item.data);
        }, idx * 600);
    });
}

function animateCupOpeningFast(cupMesh, cupData) {
    cupMesh.userData.isAnimating = true;

    const zoomDuration = 800; // Daha kısa titreme
    const startTime = Date.now();
    const startY = cupMesh.position.y;
    const startX = cupMesh.position.x;
    const startZ = cupMesh.position.z;

    function shakeAnimation() {
        const elapsed = Date.now() - startTime;
        if (elapsed < zoomDuration) {
            const intensity = 0.1 + (elapsed / zoomDuration) * 0.4;
            cupMesh.position.x = startX + (Math.random() - 0.5) * intensity;
            cupMesh.position.z = startZ + (Math.random() - 0.5) * intensity;
            requestAnimationFrame(shakeAnimation);
        } else {
            cupMesh.position.x = startX;
            cupMesh.position.z = startZ;
            launchCup(cupMesh, cupData);
        }
    }

    shakeAnimation();
}

// Normal bardak açılış animasyonu (CLASSIC ve SLOW varyantları için)
function launchCup(cupMesh, cupData) {
    const launchDuration = 500;
    const startTime = Date.now();
    const startY = cupMesh.position.y;
    const targetY = startY + 20;

    // Altındaki örümceği oluştur (fırlama başlarken)
    if (cupData.hasSpider && !cupMesh.userData.hasSpiderModel) {
        createSpider(cupMesh);
        cupMesh.userData.hasSpiderModel = true;
        
        // Sesleri burada çal (Bardak havaya kalkıp örümcek göründüğü an)
        if (typeof playSpidersVoices === 'function' && cupData.spiders) {
            playSpidersVoices(cupData.spiders);
        }
        
        // Jumpscare ekran sallantısı
        const container = document.getElementById('three-container');
        if (container) {
            container.classList.add('jumpscare-shake');
            setTimeout(function() { container.classList.remove('jumpscare-shake'); }, 800);
        }
    }

    function launchAnim() {
        const elapsed = Date.now() - startTime;
        if (elapsed < launchDuration) {
            const t = elapsed / launchDuration;
            cupMesh.position.y = startY + (targetY - startY) * Math.sin(t * Math.PI / 2);
            cupMesh.rotation.x += 0.15;
            cupMesh.rotation.z += 0.1;
            requestAnimationFrame(launchAnim);
        } else {
            // Fırlama bitti
            cupMesh.visible = false;
            cupMesh.userData.isAnimating = false;
            window.animatingCupCount--;

            // Tüm bardak animasyonları bitti mi?
            if (window.animatingCupCount <= 0) {
                window.animatingCupCount = 0;
                
                // Örümcek varsa daha uzun bekle ki oyuncu görsün
                const viewDelay = cupData.hasSpider ? 3500 : 1000;
                
                setTimeout(function() {
                    // Örümcekleri sahneden kaldır (sonraki turda gözükmesinler)
                    removeAllSpiders();
                    
                    // Kamerayı geri al
                    window.isAnimatingCup = false;
                    window.cameraLerpFactor = 0.04; // Hızı normale döndür
                    if (window.gameState) {
                        update3DScene(window.gameState);
                    }
                    
                    // Kamera geri döndükten sonra biraz bekle, sonra animasyon tamamlandı bildir
                    setTimeout(function() {
                        if (typeof window.onAnimationComplete === 'function') {
                            window.onAnimationComplete();
                        }
                    }, 800); // Kameranın geri dönmesi için ek süre
                }, viewDelay);
            }
        }
    }

    launchAnim();
}

// Jumpscare varyantı: Bardak açılıyor, sonra jumpscare patlar
function launchCupForJumpscare(cupMesh, cupData, animationType) {
    const launchDuration = 500;
    const startTime = Date.now();
    const startY = cupMesh.position.y;
    const targetY = startY + 20;

    // Jumpscare varyantında örümceği gösterme — bardağın altı boş gözükecek (ta ki jumpscare gelene kadar)

    function launchAnim() {
        const elapsed = Date.now() - startTime;
        if (elapsed < launchDuration) {
            const t = elapsed / launchDuration;
            cupMesh.position.y = startY + (targetY - startY) * Math.sin(t * Math.PI / 2);
            cupMesh.rotation.x += 0.15;
            cupMesh.rotation.z += 0.1;
            requestAnimationFrame(launchAnim);
        } else {
            // Bardak fırladı ve görünmez oldu
            cupMesh.visible = false;
            cupMesh.userData.isAnimating = false;
            window.animatingCupCount--;

            if (window.animatingCupCount <= 0) {
                window.animatingCupCount = 0;

                if (cupData.hasSpider) {
                    // DELAY varyantları için 1 saniye bekle, INSTANT için hemen (0ms) tetikle
                    var jumpscareDelay = animationType.includes('DELAY') ? 1000 : 0;
                    
                    setTimeout(function() {
                        triggerFullscreenJumpscare(cupMesh, cupData);
                    }, jumpscareDelay);
                } else {
                    // Örümcek yoksa normal devam et
                    var viewDelay = 1000;
                    setTimeout(function() {
                        removeAllSpiders();
                        window.isAnimatingCup = false;
                        window.cameraLerpFactor = 0.04;
                        if (window.gameState) {
                            update3DScene(window.gameState);
                        }
                        setTimeout(function() {
                            if (typeof window.onAnimationComplete === 'function') {
                                window.onAnimationComplete();
                            }
                        }, 800);
                    }, viewDelay);
                }
            }
        }
    }

    launchAnim();
}

// Tam ekran jumpscare efekti
function triggerFullscreenJumpscare(cupMesh, cupData) {
    console.log('[3D] JUMPSCARE TETIKLENIYOR!');
    
    // Sesleri çal
    if (typeof playSpidersVoices === 'function' && cupData.spiders) {
        playSpidersVoices(cupData.spiders);
    }
    
    // 3D sahnede de örümceği göster (arka planda)
    if (!cupMesh.userData.hasSpiderModel) {
        createSpider(cupMesh);
        cupMesh.userData.hasSpiderModel = true;
    }
    
    // Fullscreen jumpscare overlay'i göster
    var overlay = document.getElementById('jumpscare-overlay');
    if (overlay) {
        overlay.classList.remove('hidden');
        overlay.classList.add('jumpscare-active');
        
        // 3D container'ı da salla
        var container = document.getElementById('three-container');
        if (container) {
            container.classList.add('jumpscare-shake');
        }
        
        // Ekranı da salla
        document.body.classList.add('jumpscare-screen-shake');
        
        // Jumpscare süresinden sonra temizle
        setTimeout(function() {
            overlay.classList.remove('jumpscare-active');
            overlay.classList.add('hidden');
            document.body.classList.remove('jumpscare-screen-shake');
            
            if (container) {
                container.classList.remove('jumpscare-shake');
            }
            
            // Biraz daha bekle, sonra temizle
            setTimeout(function() {
                removeAllSpiders();
                window.isAnimatingCup = false;
                window.cameraLerpFactor = 0.04;
                if (window.gameState) {
                    update3DScene(window.gameState);
                }
                
                setTimeout(function() {
                    if (typeof window.onAnimationComplete === 'function') {
                        window.onAnimationComplete();
                    }
                }, 800);
            }, 500);
        }, 2500); // Jumpscare 2.5 saniye ekranda kalır
    } else {
        // Overlay bulunamadıysa normal devam et
        removeAllSpiders();
        window.isAnimatingCup = false;
        window.cameraLerpFactor = 0.04;
        if (window.gameState) {
            update3DScene(window.gameState);
        }
        setTimeout(function() {
            if (typeof window.onAnimationComplete === 'function') {
                window.onAnimationComplete();
            }
        }, 800);
    }
}

// Tüm örümcekleri sahneden kaldır
function removeAllSpiders() {
    spiderModels.forEach(spider => {
        scene.remove(spider);
        // Geometrileri ve materyalleri temizle (bellek sızıntısı önleme)
        spider.traverse(child => {
            if (child.isMesh) {
                child.geometry.dispose();
                child.material.dispose();
            }
        });
    });
    spiderModels = [];
    
    // Bardaklardaki hasSpiderModel flag'ini sıfırla
    cups.forEach(cup => {
        cup.userData.hasSpiderModel = false;
    });
}

// Basit bir 3D Örümcek modeli (Kürelerden oluşur)
function createSpider(parentCup) {
    const spiderGroup = new THREE.Group();
    
    // Gövde
    const bodyGeom = new THREE.SphereGeometry(1.5, 16, 16);
    const bodyMat = new THREE.MeshPhongMaterial({ color: 0x111111, roughness: 0.9 });
    const body = new THREE.Mesh(bodyGeom, bodyMat);
    spiderGroup.add(body);
    
    // Kırmızı gözler
    const eyeGeom = new THREE.SphereGeometry(0.3, 8, 8);
    const eyeMat = new THREE.MeshPhongMaterial({ color: 0xff0000, emissive: 0xff0000 });
    const eye1 = new THREE.Mesh(eyeGeom, eyeMat);
    eye1.position.set(0.6, 0.5, 1.2);
    spiderGroup.add(eye1);
    const eye2 = new THREE.Mesh(eyeGeom, eyeMat);
    eye2.position.set(-0.6, 0.5, 1.2);
    spiderGroup.add(eye2);

    // Bardağın altına (masaya) yerleştir
    spiderGroup.position.copy(parentCup.position);
    spiderGroup.position.y = 1.5; // Masanın üstü
    
    // Pop animasyonu için başlangıç scale
    spiderGroup.scale.set(0.1, 0.1, 0.1);
    
    scene.add(spiderGroup);
    spiderModels.push(spiderGroup);
    
    // Pop up animasyonu
    let scale = 0.1;
    function animatePop() {
        scale += 0.1;
        if (scale <= 1) {
            spiderGroup.scale.set(scale, scale, scale);
            requestAnimationFrame(animatePop);
        }
    }
    animatePop();
}

// ======================================================
// GLOBAL TIMELINE ENTEGRASYONU
// Animasyonu tamamen atlama fonksiyonları
// (Sekme arka planda iken animasyon süresi dolduğunda)
// ======================================================

// Tek bardak animasyonunu atla — direkt açık duruma getir
function skipCupAnimation(cupIndex, result) {
    if (!cups[cupIndex]) return;
    
    const cupMesh = cups[cupIndex];
    
    // Devam eden animasyonu iptal et
    cupMesh.userData.isAnimating = false;
    
    // Bardağı gizle (açıldı)
    cupMesh.visible = false;
    cupMesh.userData.isOpen = true;
    
    // Örümcek varsa göster (animasyonsuz)
    if (result && result.hasSpider && !cupMesh.userData.hasSpiderModel) {
        const spiderGroup = new THREE.Group();
        const bodyGeom = new THREE.SphereGeometry(1.5, 16, 16);
        const bodyMat = new THREE.MeshPhongMaterial({ color: 0x111111, roughness: 0.9 });
        const body = new THREE.Mesh(bodyGeom, bodyMat);
        spiderGroup.add(body);
        
        const eyeGeom = new THREE.SphereGeometry(0.3, 8, 8);
        const eyeMat = new THREE.MeshPhongMaterial({ color: 0xff0000, emissive: 0xff0000 });
        const eye1 = new THREE.Mesh(eyeGeom, eyeMat);
        eye1.position.set(0.6, 0.5, 1.2);
        spiderGroup.add(eye1);
        const eye2 = new THREE.Mesh(eyeGeom, eyeMat);
        eye2.position.set(-0.6, 0.5, 1.2);
        spiderGroup.add(eye2);
        
        spiderGroup.position.copy(cupMesh.position);
        spiderGroup.position.y = 1.5;
        spiderGroup.scale.set(1, 1, 1); // Tam boyut, animasyonsuz
        
        scene.add(spiderGroup);
        spiderModels.push(spiderGroup);
        cupMesh.userData.hasSpiderModel = true;
        
        // 2 saniye sonra örümceği kaldır
        setTimeout(() => {
            removeAllSpiders();
        }, 2000);
    }
    
    // Animasyon durumlarını temizle
    window.isAnimatingCup = false;
    window.animatingCupCount = 0;
    window.cameraLerpFactor = 0.04;
    
    // Kamerayı geri al
    targetCamPos.copy(CAM_GAME_POS);
    targetCamLook.copy(CAM_GAME_LOOK);
    
    // Callback'i çağır
    if (typeof window.onAnimationComplete === 'function') {
        window.onAnimationComplete();
    }
    
    console.log('[3D] Bardak animasyonu atlandı:', cupIndex);
}

// Çoklu bardak animasyonunu atla (Full Row)
function skipFullRowAnimation(cupIndices, result) {
    if (!cupIndices || !Array.isArray(cupIndices)) return;
    
    cupIndices.forEach(idx => {
        if (!cups[idx]) return;
        const cupMesh = cups[idx];
        cupMesh.userData.isAnimating = false;
        cupMesh.visible = false;
        cupMesh.userData.isOpen = true;
    });
    
    // Örümcek olan bardakları kontrol et
    if (result && result.results) {
        result.results.forEach(r => {
            if (r.hasSpider && cups[r.cupIndex] && !cups[r.cupIndex].userData.hasSpiderModel) {
                const cupMesh = cups[r.cupIndex];
                const spiderGroup = new THREE.Group();
                const bodyGeom = new THREE.SphereGeometry(1.5, 16, 16);
                const bodyMat = new THREE.MeshPhongMaterial({ color: 0x111111, roughness: 0.9 });
                const body = new THREE.Mesh(bodyGeom, bodyMat);
                spiderGroup.add(body);
                
                spiderGroup.position.copy(cupMesh.position);
                spiderGroup.position.y = 1.5;
                spiderGroup.scale.set(1, 1, 1);
                
                scene.add(spiderGroup);
                spiderModels.push(spiderGroup);
                cupMesh.userData.hasSpiderModel = true;
            }
        });
        
        // Örümcekler varsa 2 saniye sonra kaldır
        if (result.totalDamage > 0) {
            setTimeout(() => {
                removeAllSpiders();
            }, 2000);
        }
    }
    
    // Animasyon durumlarını temizle
    window.isAnimatingCup = false;
    window.animatingCupCount = 0;
    window.cameraLerpFactor = 0.04;
    
    // Kamerayı geri al
    targetCamPos.copy(CAM_GAME_POS);
    targetCamLook.copy(CAM_GAME_LOOK);
    
    // Callback'i çağır
    if (typeof window.onAnimationComplete === 'function') {
        window.onAnimationComplete();
    }
    
    console.log('[3D] Full-row animasyonu atlandı:', cupIndices);
}

// Animasyonu belirli bir noktaya ileri sar (kullanılmıyor ama API olarak kalsın)
function setAnimationElapsed(elapsedMs) {
    console.log('[3D] Animasyon ileri sarılıyor:', elapsedMs, 'ms');
}
