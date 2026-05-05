// ======================================================
// 🕷️ ÖRÜMCEK RULETİ — Three.js 3D Oyun Motoru
// ======================================================

window.isAnimatingCup = false;
window.animatingCupCount = 0; // Aynı anda kaç bardak animasyonu oynuyor

// Bardak hover broadcast
let lastEmittedHoverCup = -1; // Son yayınlanan hover bardak index'i
window.remoteCupHover = -1; // Diğer oyuncudan gelen hover bilgisi
let lastRemoteCupHover = -1; // Önceki uzak hover (eski rengi geri koymak için)

// Uzaktan gelen bardak hover'ını anında sahneye uygula
function applyRemoteCupHover(cupIndex) {
    if (!cups || cups.length === 0) return;
    
    // Önceki hover'ı normal renge döndür
    if (lastRemoteCupHover >= 0 && cups[lastRemoteCupHover]) {
        const prevCup = cups[lastRemoteCupHover];
        if (!prevCup.userData.isOpen && !prevCup.userData.isAnimating) {
            prevCup.material = cupMaterial;
            prevCup.position.y = 3;
        }
    }
    
    // Yeni hover'ı uygula
    if (cupIndex >= 0 && cups[cupIndex]) {
        const cup = cups[cupIndex];
        if (!cup.userData.isOpen && !cup.userData.isAnimating) {
            cup.material = cupHighlightMaterial;
            cup.position.y = 4;
        }
    }
    
    lastRemoteCupHover = cupIndex;
}

let scene, camera, renderer, raycaster, mouse;
let table, cups = [];
let spiderModels = []; // Örümcek mesh'leri

// Kamera hedefleri (Yumuşak geçiş için)
const CAM_GAME_POS = new THREE.Vector3(0, 45, 25); // Masanın tamamını gösterecek uzaklık ve biraz daha karşıdan
const CAM_GAME_LOOK = new THREE.Vector3(0, 0, 0);

let targetCamPos = new THREE.Vector3().copy(CAM_GAME_POS);
let targetCamLook = new THREE.Vector3().copy(CAM_GAME_LOOK);
let currentCamLook = new THREE.Vector3().copy(CAM_GAME_LOOK);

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
  // Masa Yüzeyi
  const tableGeom = new THREE.BoxGeometry(45, 3, 30);
  const tableMat = new THREE.MeshPhongMaterial({
    color: 0x4a2815, // Koyu ahşap
    roughness: 0.8,
  });
  table = new THREE.Mesh(tableGeom, tableMat);
  table.position.y = -1.5;
  table.receiveShadow = true;
  scene.add(table);

  // Masa Kenarlığı
  const borderGeom = new THREE.BoxGeometry(47, 4, 32);
  const borderMat = new THREE.MeshPhongMaterial({
    color: 0x2a1208, // Daha koyu ahşap kenarlık
  });
  const border = new THREE.Mesh(borderGeom, borderMat);
  border.position.y = -2;
  border.receiveShadow = true;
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
    // Masanın hemen üstüne oturt
    cupMesh.position.set(startX + c * spacingX, 3, startZ + r * spacingZ);
    cupMesh.castShadow = true;
    cupMesh.receiveShadow = true;

    // Özel veriler ekle
    cupMesh.userData = {
      index: i,
      row: r,
      col: c,
      isOpen: false,
      isPlaced: false, // Yerleştirme aşaması için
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
    const remoteCup = cups[window.remoteCupHover];
    if (remoteCup && !remoteCup.userData.isOpen && !remoteCup.userData.isAnimating) {
      remoteCup.material = cupHighlightMaterial;
      remoteCup.position.y = 4;
    }
  }

  // Kesişim kontrolü (Sadece benim sıramsa veya yerleştirme aşamasındaysam)
  if (window.gameState.phase === 'placing' || (window.gameState.phase === 'playing' && window.gameState.isMyTurn)) {
    const intersects = raycaster.intersectObjects(cups);
    let hoveredIndex = -1;
    
    if (intersects.length > 0) {
      const hoveredCup = intersects[0].object;
      hoveredIndex = hoveredCup.userData.index;
      
      // Kapalıysa vurgula ve hafifçe yukarı kaldır (Hover efekti)
      if (!hoveredCup.userData.isOpen) {
        hoveredCup.material = cupHighlightMaterial;
        hoveredCup.position.y = 4;
        
        // Full-Row highlight
        if (window.gameState.phase === 'playing' && window.gameState.pendingAction && window.gameState.pendingAction.type === 'full-row') {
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
            });
        }
        
        // 2×2 Blok highlight
        if (window.gameState.phase === 'playing' && window.gameState.pendingAction && window.gameState.pendingAction.type === 'open-2x2') {
            const startRow = hoveredCup.userData.row;
            const startCol = hoveredCup.userData.col;
            for (let r = startRow; r <= Math.min(startRow + 1, 4); r++) {
                for (let c = startCol; c <= Math.min(startCol + 1, 6); c++) {
                    const idx = r * 7 + c;
                    if (cups[idx] && !cups[idx].userData.isOpen) {
                        cups[idx].material = cupHighlightMaterial;
                    }
                }
            }
        }
      }
    }
    
    // Bardak hover değiştiyse sunucuya gönder (playing phase'de)
    if (window.gameState.phase === 'playing' && hoveredIndex !== lastEmittedHoverCup) {
      lastEmittedHoverCup = hoveredIndex;
      if (window.gameSocket) {
        window.gameSocket.emit('cup-hover', { cupIndex: hoveredIndex });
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
  camera.position.lerp(targetCamPos, 0.04);
  currentCamLook.lerp(targetCamLook, 0.04);
  camera.lookAt(currentCamLook);

  renderer.render(scene, camera);
}

// --- APP.JS İLE İLETİŞİM İÇİN FONKSİYONLAR ---

// Oyun durumu değiştiğinde 3D sahneyi güncelle
function update3DScene(state) {
  if (!scene) init3D();
  
  const container = document.getElementById('three-container');
  // Sadece yerleştirme ve oyun ekranında 3D sahneyi göster
  if (state.phase === 'placing' || state.phase === 'playing') {
      container.style.display = 'block';
  } else {
      container.style.display = 'none';
  }

  // Kamera açısını belirle
  // Animasyon sırasındaysak kamera değişikliklerini atla
  if (!window.isAnimatingCup) {
      targetCamPos.copy(CAM_GAME_POS);
      targetCamLook.copy(CAM_GAME_LOOK);
  }

  // Bardakların durumunu senkronize et
  state.cups.forEach((cupData, i) => {
    const cupMesh = cups[i];
    const wasOpen = cupMesh.userData.isOpen;
    cupMesh.userData.isOpen = cupData.isOpen;
    
    if (cupData.isOpen) {
      if (!wasOpen) {
          // Yeni açıldı
          animateCupOpening(cupMesh, cupData);
      } else if (!cupMesh.userData.isAnimating) {
          // Daha önceden açıktı ve animasyonu yok, bardağı gizle
          cupMesh.visible = false;
          // Örümceği yeniden oluşturma — sadece animasyon sırasında gösterilir
      }
    } else {
      // Kapalıysa normal göster
      cupMesh.material = cupMaterial;
      // Eğer şu an titremiyorsa pozisyonunu ayarla
      if (!cupMesh.userData.isAnimating) {
          cupMesh.position.y = 3;
          cupMesh.rotation.set(0, 0, 0); 
      }
      cupMesh.visible = true;
    }
  });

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

function animateCupOpening(cupMesh, cupData) {
    cupMesh.userData.isAnimating = true;
    window.animatingCupCount++;
    
    const isFirstAnimation = !window.isAnimatingCup;
    window.isAnimatingCup = true;

    // Hedef kamerayı bardağa doğru zoom yapacak şekilde ayarla
    const cupPos = cupMesh.position.clone();
    
    // Sadece tek bardak açılıyorsa zoom yap, full-row gibi çoklu açılışlarda zoom yapma
    if (isFirstAnimation && window.animatingCupCount === 1) {
        // Kamerayı bardağa yaklaştır
        const zoomPos = new THREE.Vector3(cupPos.x, cupPos.y + 12, cupPos.z + 10);
        targetCamPos.copy(zoomPos);
        targetCamLook.copy(cupPos);
    }

    // Titreme (shake) ve Zoom süresi
    const zoomDuration = 1500; // ms
    const startTime = Date.now();
    const startY = cupMesh.position.y;
    const startX = cupMesh.position.x;
    const startZ = cupMesh.position.z;

    function shakeAnimation() {
        const elapsed = Date.now() - startTime;
        if (elapsed < zoomDuration) {
            // Titreme giderek artar
            const intensity = 0.1 + (elapsed / zoomDuration) * 0.4;
            cupMesh.position.x = startX + (Math.random() - 0.5) * intensity;
            cupMesh.position.z = startZ + (Math.random() - 0.5) * intensity;
            requestAnimationFrame(shakeAnimation);
        } else {
            // Titreme bitti, bardağı düzelt
            cupMesh.position.x = startX;
            cupMesh.position.z = startZ;
            launchCup(cupMesh, cupData);
        }
    }

    shakeAnimation();
}

function launchCup(cupMesh, cupData) {
    const launchDuration = 500;
    const startTime = Date.now();
    const startY = cupMesh.position.y;
    const targetY = startY + 20;

    // Altındaki örümceği oluştur (fırlama başlarken)
    if (cupData.hasSpider && !cupMesh.userData.hasSpiderModel) {
        createSpider(cupMesh);
        cupMesh.userData.hasSpiderModel = true;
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
                const viewDelay = cupData.hasSpider ? 2000 : 1000;
                
                setTimeout(() => {
                    // Örümcekleri sahneden kaldır (sonraki turda gözükmesinler)
                    removeAllSpiders();
                    
                    // Kamerayı geri al
                    window.isAnimatingCup = false;
                    if (window.gameState) {
                        targetCamPos.copy(CAM_GAME_POS);
                        targetCamLook.copy(CAM_GAME_LOOK);
                    }
                    
                    // Kamera geri döndükten sonra biraz bekle, sonra animasyon tamamlandı bildir
                    setTimeout(() => {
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
