# SNMP ve Syslog Temelli Ağ İzleme

BSM-451 Ağ Programlama dersi için geliştirilen web uygulaması. Ağ cihazlarından SNMP ile sistem adı ve çalışma süresi okur, Syslog mesajlarını UDP üzerinden alır ve sonuçları SQLite’ta saklar. React arayüzünde cihazların son sorgu durumunu, ölçüm geçmişini ve filtrelenebilir Syslog kayıtlarını gösterir.

## Kurulum

Node.js 24.x ve npm gerekir. Komutları depo kök dizininde çalıştır.

```sh
npm ci --prefix lab
npm ci --prefix server
npm ci --prefix client
```

Üç ayrı terminal aç ve her birinde tablodaki komutlardan birini çalıştır.

| Terminal | Komut | Adres |
| --- | --- | --- |
| 1 · SNMP test ajanı | `node lab/snmp-agent.mjs` | `127.0.0.1:1161` · UDP |
| 2 · Node.js sunucusu | `node server/index.mjs` | `127.0.0.1:3000` · HTTP, `127.0.0.1:5514` · UDP |
| 3 · React arayüzü | `npm --prefix client run dev` | [127.0.0.1:5174](http://127.0.0.1:5174/) |

Sunucu ilk açılışta `server/data/monitoring.sqlite` dosyasını otomatik oluşturur. Syslog alıcısı sunucuyla birlikte başlar. UDP 5514 başka bir süreç tarafından kullanılıyorsa, örneğin `lab/syslog-listener.mjs` açık kaldıysa, o süreci durdurup sunucuyu tekrar başlat.

## Yerel demo

1. [Arayüzü aç](http://127.0.0.1:5174/). **Cihazlar** ekranında **Cihaz ekle** düğmesine bas. Ad olarak `Lab device`, adres olarak `127.0.0.1` ve SNMP portu olarak `1161` gir. Kayıt zaten varsa listeden seç.
2. **SNMP geçmişi** bölümünde **Yanıt alındı** durumunu, `ag-programlama-lab` sistem adını ve çalışma süresini kontrol et. Sunucu, cihaz kaydedildiğinde bir sorgu başlatır ve varsayılan olarak 30 saniyede bir sorgular.
3. **Syslog** ekranını aç. Ayrı bir terminalde `node lab/send-syslog.mjs` çalıştır. Gelen **Step 1 test message** kaydını görmeli ve **Bilgi** önem düzeyiyle filtreleyebilmelisin.
4. SNMP ajanını `Ctrl+C` ile durdur. Bir sonraki başarısız sorgu **Zaman aşımı** olarak kaydedilir. Ajanı yeniden başlatınca yeni bir **Yanıt alındı** kaydı gelir. Önceki ölçümler ve Syslog kayıtları, Node.js sunucusu yeniden başlatılsa da SQLite’ta kalır.

## Mimari

```mermaid
flowchart LR
    UI["React arayüzü"] <-->|"REST / JSON"| Server["Node.js sunucusu"]
    Server <-->|"Okuma ve yazma"| DB[("SQLite")]
    Server <-->|"SNMP GET ve yanıt"| Agent["SNMP ajanı"]
    Sender["Syslog gönderen cihaz"] -->|"UDP Syslog"| Server
```

| Dizin | İçerik |
| --- | --- |
| `client/` | React ekranları ve Vite yapılandırması |
| `server/` | REST API, SQLite şeması, SNMP sorgulayıcısı ve Syslog alıcısı |
| `lab/` | Yerel SNMP ajanı, Syslog göndericisi ve bağımsız test dinleyicisi |

## REST API

| Yöntem | Uç nokta | İşlev |
| --- | --- | --- |
| GET | `/api/devices` | Kayıtlı cihazları listeler |
| POST | `/api/devices` | `name`, `host` ve isteğe bağlı `snmpPort` ile cihaz ekler. Varsayılan port 161’dir. |
| GET | `/api/devices/:id` | Bir cihazın kayıt bilgilerini döndürür |
| GET | `/api/devices/:id/samples` | Cihazın son 100 SNMP sonucunu, en yeni kayıt başta olacak şekilde döndürür |
| GET | `/api/syslog` | `sourceAddress` ve `severity` filtreleriyle eşleşen son 100 Syslog kaydını döndürür |

```sh
curl -fsS http://127.0.0.1:3000/api/devices
curl -fsS 'http://127.0.0.1:3000/api/syslog?sourceAddress=127.0.0.1&severity=6'
```

Syslog önem seviyesi 0 ile 7 arasındadır. Geçerli bir öncelik alanı bulunmayan iletiler ham metinleriyle birlikte kaydedilir ve önem seviyesi boş kalır.

## Yapılandırma

| Ortam değişkeni | Varsayılan | Kullanım |
| --- | --- | --- |
| `PORT` | `3000` | REST API portu |
| `DB_PATH` | `server/data/monitoring.sqlite` | SQLite dosyası |
| `SNMP_POLL_INTERVAL_MS` | `30000` | Sorgu aralığı, milisaniye |
| `SNMP_COMMUNITY` | Yerel ajan için `ag-programlama-lab` | SNMPv2c community değeri. Yerel test dışındaki cihazlar için ayarlanır. |
| `SYSLOG_HOST` | `127.0.0.1` | Syslog alıcısının dinleme adresi |
| `SYSLOG_PORT` | `5514` | Syslog UDP portu |
| `API_TARGET` | `http://127.0.0.1:3000` | Vite’ın API isteklerini yönlendirdiği adres |

## Derleme

```sh
npm --prefix client run build
```

Çıktı `client/dist/` dizinine yazılır. Yerel önizleme için Node.js sunucusunu açık tutup `npm --prefix client run preview` komutunu çalıştır.
