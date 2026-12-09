import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './database.mjs';
import { createSnmpPoller } from './snmp.mjs';
import { openSyslogReceiver } from './syslog.mjs';

const host = '127.0.0.1';
const port = Number(process.env.PORT ?? '3000');
const defaultDatabase = fileURLToPath(new URL('./data/monitoring.sqlite', import.meta.url));
const maxBodyBytes = 4096;
const hostnamePattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

const database = openDatabase(process.env.DB_PATH ?? defaultDatabase);
const deviceColumns = 'id, name, host, snmp_port AS snmpPort, created_at AS createdAt';
const listDevices = database.prepare(`SELECT ${deviceColumns} FROM devices ORDER BY id`);
const getDevice = database.prepare(`SELECT ${deviceColumns} FROM devices WHERE id = ?`);
const createDevice = database.prepare(`
  INSERT INTO devices (name, host, snmp_port)
  VALUES (?, ?, ?)
  ON CONFLICT (host, snmp_port) DO NOTHING
  RETURNING ${deviceColumns}
`);
const insertSample = database.prepare(`
  INSERT INTO snmp_samples (device_id, status, sys_name, sys_uptime_ticks, error_message)
  VALUES (?, ?, ?, ?, ?)
`);
const listSamples = database.prepare(`
  SELECT id, device_id AS deviceId, sampled_at AS sampledAt, status,
         sys_name AS sysName, sys_uptime_ticks AS sysUpTimeTicks, error_message AS errorMessage
  FROM snmp_samples
  WHERE device_id = ?
  ORDER BY sampled_at DESC, id DESC
  LIMIT 100
`);
const insertSyslogEvent = database.prepare(`
  INSERT INTO syslog_events (source_address, severity, raw_message)
  VALUES (?, ?, ?)
`);
const listSyslogEvents = database.prepare(`
  SELECT id, source_address AS sourceAddress, received_at AS receivedAt,
         severity, raw_message AS rawMessage
  FROM syslog_events
  WHERE (:sourceAddress IS NULL OR source_address = :sourceAddress)
    AND (:severity IS NULL OR severity = :severity)
  ORDER BY received_at DESC, id DESC
  LIMIT 100
`);
const poller = createSnmpPoller({
  listDevices: () => listDevices.all(),
  saveSample(deviceId, { status, sysName = null, sysUpTimeTicks = null, errorMessage = null }) {
    insertSample.run(deviceId, status, sysName, sysUpTimeTicks, errorMessage);
  },
  intervalMs: Number(process.env.SNMP_POLL_INTERVAL_MS ?? '30000'),
  community: process.env.SNMP_COMMUNITY,
});
const syslogReceiver = await openSyslogReceiver({
  host: process.env.SYSLOG_HOST ?? host,
  port: Number(process.env.SYSLOG_PORT ?? '5514'),
  saveEvent(sourceAddress, severity, rawMessage) {
    insertSyslogEvent.run(sourceAddress, severity, rawMessage);
  },
});

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(response, status, data, headers = {}) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  response.end(JSON.stringify(data));
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size <= maxBodyBytes) chunks.push(chunk);
  }
  if (size > maxBodyBytes) {
    throw new RequestError(413, 'Request body exceeds 4096 bytes.');
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError(400, 'Request body must contain valid JSON.');
  }
}

function validateDevice(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new RequestError(400, 'Request body must be a JSON object.');
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const deviceHost = typeof body.host === 'string' ? body.host.trim().toLowerCase() : '';
  const { snmpPort = 161 } = body;

  if (!name || name.length > 100) {
    throw new RequestError(400, 'Device name must contain 1 to 100 characters.');
  }
  if (deviceHost.length > 253 || (!isIP(deviceHost) && !hostnamePattern.test(deviceHost))) {
    throw new RequestError(400, 'Host must be a hostname or IP address.');
  }
  if (!Number.isInteger(snmpPort) || snmpPort < 1 || snmpPort > 65535) {
    throw new RequestError(400, 'SNMP port must be an integer from 1 to 65535.');
  }

  return { name, host: deviceHost, snmpPort };
}

const server = createServer(async (request, response) => {
  const [path, query] = request.url.split('?', 2);
  const devicePath = /^\/api\/devices\/(\d+)(\/samples)?$/.exec(path);

  try {
    if (path === '/api/devices' && request.method === 'GET') {
      return sendJson(response, 200, listDevices.all());
    }

    if (path === '/api/devices' && request.method === 'POST') {
      const device = validateDevice(await readJson(request));
      const saved = createDevice.get(device.name, device.host, device.snmpPort);
      if (!saved) throw new RequestError(409, 'A device already uses this host and SNMP port.');
      sendJson(response, 201, saved, { Location: `/api/devices/${saved.id}` });
      poller.poll(saved);
      return;
    }

    if (devicePath && request.method === 'GET') {
      const id = Number(devicePath[1]);
      const device = Number.isSafeInteger(id) ? getDevice.get(id) : undefined;
      if (!device) throw new RequestError(404, 'Device not found.');
      if (devicePath[2]) return sendJson(response, 200, listSamples.all(id));
      return sendJson(response, 200, device);
    }

    if (path === '/api/syslog' && request.method === 'GET') {
      const filters = new URLSearchParams(query);
      const sourceAddress = filters.get('sourceAddress');
      const severity = filters.get('severity');
      if (sourceAddress !== null && !isIP(sourceAddress)) {
        throw new RequestError(400, 'sourceAddress must be an IP address.');
      }
      if (severity !== null && !/^[0-7]$/.test(severity)) {
        throw new RequestError(400, 'severity must be an integer from 0 to 7.');
      }
      const events = listSyslogEvents.all({
        sourceAddress,
        severity: severity === null ? null : Number(severity),
      });
      return sendJson(response, 200, events);
    }

    if (path === '/api/devices' || devicePath || path === '/api/syslog') {
      const allow = path === '/api/devices' ? 'GET, POST' : 'GET';
      return sendJson(response, 405, { error: 'Method not allowed.' }, { Allow: allow });
    }

    throw new RequestError(404, 'Route not found.');
  } catch (error) {
    if (error instanceof RequestError) {
      return sendJson(response, error.status, { error: error.message });
    }

    console.error(error);
    return sendJson(response, 500, { error: 'Internal server error.' });
  }
});

server.listen(port, host, () => {
  poller.start();
  console.log(`API listening at http://${host}:${server.address().port}`);
  const syslogAddress = syslogReceiver.address();
  console.log(`Syslog listening on UDP ${syslogAddress.address}:${syslogAddress.port}`);
});

let shuttingDown = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    await Promise.all([
      new Promise((resolve) => server.close(resolve)),
      new Promise((resolve) => syslogReceiver.close(resolve)),
      poller.stop(),
    ]);
    database.close();
  });
}
