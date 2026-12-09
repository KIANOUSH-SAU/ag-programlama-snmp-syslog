import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { requestJson, usePolling } from './api.js';
import './styles.css';

const dateFormat = new Intl.DateTimeFormat('tr-TR', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
const statuses = {
  ok: 'Yanıt alındı',
  timeout: 'Zaman aşımı',
  error: 'Sorgu hatası',
  pending: 'Ölçüm bekleniyor',
};
const severityLabels = ['Acil', 'Alarm', 'Kritik', 'Hata', 'Uyarı', 'Bildirim', 'Bilgi', 'Hata ayıklama'];

function formatDate(value) {
  return dateFormat.format(new Date(value));
}

function formatUptime(ticks) {
  if (ticks == null) return '—';
  const seconds = Math.floor(ticks / 100);
  const parts = [
    [Math.floor(seconds / 86400), 'g'],
    [Math.floor(seconds / 3600) % 24, 'sa'],
    [Math.floor(seconds / 60) % 60, 'dk'],
    [seconds % 60, 'sn'],
  ];
  return parts.filter(([value]) => value > 0).map(([value, unit]) => `${value} ${unit}`).join(' ') || '0 sn';
}

function Status({ value = 'pending' }) {
  return <span>{statuses[value]}</span>;
}

function Notice({ error, children }) {
  return <p className={`notice${error ? ' notice--error' : ''}`} role={error ? 'alert' : undefined}>{children}</p>;
}

function AddDevice({ onClose, onSaved }) {
  const dialog = useRef(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    dialog.current.showModal();
  }, []);

  async function addDevice(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(null);
    setSaving(true);
    try {
      const device = await requestJson('/api/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.get('name'),
          host: form.get('host'),
          snmpPort: Number(form.get('port')),
        }),
      });
      onSaved(device);
    } catch (error) {
      setError(error.message);
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="add-title" onCancel={event => {
      event.preventDefault();
      if (!saving) onClose();
    }}>
      <form onSubmit={addDevice} className="device-form">
        <h2 id="add-title">Cihaz ekle</h2>
        <label>Cihaz adı<input name="name" required maxLength={100} placeholder="Laboratuvar cihazı" /></label>
        <label>IP adresi veya ana bilgisayar adı<input name="host" required maxLength={253} placeholder="127.0.0.1" /></label>
        <label>SNMP portu<input name="port" type="number" min="1" max="65535" defaultValue="161" required /></label>
        {error && <Notice error>{error}</Notice>}
        <div className="form-actions">
          <button className="danger" type="button" disabled={saving} onClick={onClose}>Vazgeç</button>
          <button className="success" disabled={saving}>{saving ? 'Kaydediliyor…' : 'Kaydet'}</button>
        </div>
      </form>
    </dialog>
  );
}

function Devices() {
  const devices = usePolling('/api/devices');
  const [selectedId, setSelectedId] = useState(null);
  const [adding, setAdding] = useState(false);
  const selected = devices.data?.find(device => device.id === selectedId) ?? devices.data?.[0];
  const samples = usePolling(selected ? `/api/devices/${selected.id}/samples` : null);
  const latest = samples.data?.[0];

  return (
    <>
      <header className="page-header">
        <h1>Cihazlar</h1>
        <button className="success" onClick={() => setAdding(true)}>Cihaz ekle</button>
      </header>
      {devices.error && <Notice error>{devices.error}</Notice>}
      <section className="metrics" aria-label="Cihaz özeti">
        <div className="metric"><span>Kayıtlı cihazlar</span><strong>{devices.data?.length ?? '—'}</strong></div>
        <div className="metric">
          <span>Son SNMP durumu</span>
          <div>{selected ? <Status value={latest?.status} /> : '—'}</div>
          {latest && <small>{formatDate(latest.sampledAt)}</small>}
        </div>
        <div className="metric"><span>SNMP çalışma süresi</span><strong>{formatUptime(latest?.sysUpTimeTicks)}</strong></div>
      </section>
      <div className="device-layout">
        <section className="panel" aria-labelledby="device-list-title">
          <div className="panel-heading"><h2 id="device-list-title">Cihaz listesi</h2></div>
          {devices.data?.length ? (
            <ul className="device-list">
              {devices.data.map(device => (
                <li key={device.id}>
                  <button className="device-select" aria-pressed={selected?.id === device.id}
                    onClick={() => setSelectedId(device.id)}>
                    <strong>{device.name}</strong>
                    <small className="mono">{device.host.includes(':') ? `[${device.host}]` : device.host}:{device.snmpPort}</small>
                  </button>
                </li>
              ))}
            </ul>
          ) : !devices.error && <Notice>{devices.data ? 'Henüz cihaz eklenmedi.' : 'Cihazlar yükleniyor…'}</Notice>}
        </section>
        <section className="panel" aria-labelledby="history-title">
          <div className="panel-heading history-heading">
            <div><h2 id="history-title">SNMP geçmişi</h2>{selected && <p>{selected.name}</p>}</div>
            <button className="warning" onClick={samples.refresh} disabled={!selected}>Yenile</button>
          </div>
          {samples.error && <Notice error>{samples.error}</Notice>}
          {samples.data?.length ? (
            <div className="table-wrap history-table">
              <table>
                <thead><tr><th>Zaman</th><th>Durum</th><th>Sistem adı</th><th>Çalışma süresi</th></tr></thead>
                <tbody>{samples.data.map(sample => (
                  <tr key={sample.id}>
                    <td><time dateTime={sample.sampledAt}>{formatDate(sample.sampledAt)}</time></td>
                    <td><Status value={sample.status} />{sample.errorMessage && <small className="sample-error">{sample.errorMessage}</small>}</td>
                    <td className="mono">{sample.sysName ?? '—'}</td>
                    <td>{formatUptime(sample.sysUpTimeTicks)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : !samples.error && <Notice>{selected ? (samples.data ? 'İlk SNMP sorgusu bekleniyor.' : 'Ölçümler yükleniyor…') : 'Geçmişi görüntülemek için bir cihaz ekle.'}</Notice>}
        </section>
      </div>
      {adding && <AddDevice onClose={() => setAdding(false)} onSaved={device => {
        setSelectedId(device.id);
        devices.refresh();
        setAdding(false);
      }} />}
    </>
  );
}

function Syslog() {
  const [filters, setFilters] = useState('');
  const { data, error, refresh } = usePolling(`/api/syslog?${filters}`);

  return (
    <>
      <header className="page-header">
        <h1>Syslog</h1>
        <button className="warning" onClick={refresh}>Yenile</button>
      </header>
      <section className="panel" aria-labelledby="event-title">
        <div className="panel-heading"><h2 id="event-title">Günlük mesajları</h2></div>
        <form className="filters" onSubmit={event => {
          event.preventDefault();
          const query = new URLSearchParams();
          for (const [key, value] of new FormData(event.currentTarget)) {
            if (value.trim()) query.set(key, value.trim());
          }
          setFilters(query.toString());
        }} onReset={() => setFilters('')}>
          <label>Kaynak IP<input name="sourceAddress" placeholder="127.0.0.1" /></label>
          <label>Önem seviyesi<select name="severity" defaultValue="">
            <option value="">Tümü</option>
            {severityLabels.map((label, index) => <option value={index} key={label}>{label}</option>)}
          </select></label>
          <button className="warning">Filtrele</button>
          <button className="danger" type="reset">Temizle</button>
        </form>
        {error && <Notice error>{error}</Notice>}
        {data?.length ? (
          <div className="table-wrap">
            <table className="syslog-table">
              <thead><tr><th>Alınma zamanı</th><th>Kaynak IP</th><th>Önem</th><th>Ham mesaj</th></tr></thead>
              <tbody>{data.map(entry => (
                <tr key={entry.id}>
                  <td><time dateTime={entry.receivedAt}>{formatDate(entry.receivedAt)}</time></td>
                  <td className="mono">{entry.sourceAddress}</td>
                  <td>{severityLabels[entry.severity] ?? 'Bilinmiyor'}</td>
                  <td className="mono raw-message">{entry.rawMessage}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : !error && <Notice>{data ? 'Gösterilecek Syslog mesajı yok.' : 'Mesajlar yükleniyor…'}</Notice>}
      </section>
    </>
  );
}

function App() {
  const [page, setPage] = useState('devices');
  return (
    <>
      <header className="top-bar">
        <strong>Ağ İzleme</strong>
        <nav aria-label="Ana menü">
          <button aria-current={page === 'devices' ? 'page' : undefined} onClick={() => setPage('devices')}>Cihazlar</button>
          <button aria-current={page === 'syslog' ? 'page' : undefined} onClick={() => setPage('syslog')}>Syslog</button>
        </nav>
      </header>
      <main>{page === 'devices' ? <Devices /> : <Syslog />}</main>
    </>
  );
}

createRoot(document.getElementById('root')).render(<App />);
