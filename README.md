# 🕷️ Örümcek Ruleti — Kurulum ve Entegrasyon Kılavuzu

## Proje Hakkında
Örümcek Ruleti, 2-4 oyuncunun farklı cihazlardan bağlanarak oynadığı online gerilimli parti oyunudur. 35 bardağın altına örümceklerini gizle ve son ayakta kalan sen ol!

## Gereksinimler
- **Node.js** v18+ ([nodejs.org](https://nodejs.org))
- Modern bir web tarayıcısı (Chrome, Firefox, Edge, Safari)

## Kurulum

### 1. Bağımlılıkları Kur
```bash
cd server
npm install
```

### 2. Sunucuyu Başlat
```bash
cd server
node server.js
```

Sunucu varsayılan olarak `http://localhost:3000` adresinde çalışır.

Farklı port kullanmak için:
```bash
PORT=8080 node server.js
```

### 3. Oyuna Eriş
Tarayıcıdan `http://localhost:3000` adresine git.

## Sikhaz Games Entegrasyonu

### Sunucuya Yükleme
1. Tüm `örümcek-ruleti/` klasörünü sunucuya yükle
2. `server/` klasöründe `npm install` çalıştır
3. `node server.js` ile sunucuyu başlat (PM2 veya systemd ile arka planda çalıştırılabilir)

### PM2 ile Çalıştırma (Önerilen)
```bash
npm install -g pm2
cd server
pm2 start server.js --name orumcek-ruleti
pm2 save
```

### Nginx Reverse Proxy (Opsiyonel)
```nginx
location /orumcek-ruleti/ {
    proxy_pass http://localhost:3000/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
}
```

### Ana Sayfaya Oyun Kartı Ekleme
Ana sayfadaki oyun listesine yeni kart ekle:
- **Başlık:** Örümcek Ruleti
- **Açıklama:** 2-4 oyunculu gerilimli parti oyunu
- **Link:** `sikhazgames.tech/orumcek-ruleti/`

## Dosya Yapısı
```
server/
  package.json      ← Bağımlılıklar
  server.js         ← Express + Socket.io sunucusu
  game-logic.js     ← Oyun motoru

public/
  index.html        ← Ana sayfa
  style.css         ← Stiller
  app.js            ← İstemci kodu
  assets/           ← Görseller
```

## Nasıl Oynanır
1. Bir oyuncu "Oda Oluştur" der ve 6 haneli bir oda kodu alır
2. Diğer oyuncular bu kodu girerek odaya katılır (2-4 oyuncu)
3. Host "Oyunu Başlat" der
4. Herkes aynı anda 3 örümceğini 35 bardağın altına gizler
5. Sırayla bardak açılır veya kart çekilir
6. Örümcek bulan can kaybeder, canı biten elenir
7. Son ayakta kalan kazanır! 🏆
