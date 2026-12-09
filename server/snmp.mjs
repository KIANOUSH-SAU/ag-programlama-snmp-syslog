import { lookup } from 'node:dns/promises';
import snmp from 'net-snmp';

const systemOids = ['1.3.6.1.2.1.1.5.0', '1.3.6.1.2.1.1.3.0'];
const labCommunity = 'ag-programlama-lab';
const timeoutMs = 1500;

async function readDevice(device, configuredCommunity) {
  const isLocal = ['127.0.0.1', 'localhost', '::1'].includes(device.host);
  const community = configuredCommunity || (isLocal ? labCommunity : undefined);
  if (!community) {
    return { status: 'error', errorMessage: 'Set SNMP_COMMUNITY to poll this device.' };
  }

  let target;
  try {
    target = await lookup(device.host, { order: 'ipv4first' });
  } catch {
    return { status: 'error', errorMessage: 'Device hostname could not be resolved.' };
  }

  const session = snmp.createSession(target.address, community, {
    port: device.snmpPort,
    transport: target.family === 6 ? 'udp6' : 'udp4',
    version: snmp.Version2c,
    retries: 0,
    timeout: timeoutMs,
  });

  let values;
  try {
    values = await new Promise((resolve, reject) => {
      session.once('error', reject);
      session.get(systemOids, (error, varbinds) => {
        if (error) reject(error);
        else resolve(varbinds);
      });
    });
  } catch (error) {
    if (error instanceof snmp.RequestTimedOutError) {
      return { status: 'timeout', errorMessage: 'No SNMP response received.' };
    }
    return { status: 'error', errorMessage: 'SNMP request failed.' };
  } finally {
    session.close();
  }

  const [name, uptime] = values;
  const sysName = name?.type === snmp.ObjectType.OctetString ? name.value.toString('utf8') : null;
  const sysUpTimeTicks = uptime?.type === snmp.ObjectType.TimeTicks ? uptime.value : null;

  if (sysName === null || sysUpTimeTicks === null) {
    return { status: 'error', sysName, sysUpTimeTicks, errorMessage: 'SNMP response is missing a system value.' };
  }
  return { status: 'ok', sysName, sysUpTimeTicks };
}

export function createSnmpPoller({ listDevices, saveSample, intervalMs, community }) {
  if (!Number.isInteger(intervalMs) || intervalMs < 1 || intervalMs > 2_147_483_647) {
    throw new Error('SNMP_POLL_INTERVAL_MS must be a positive millisecond interval supported by Node.js.');
  }

  const activePolls = new Map();
  let timer;
  let stopped = false;

  function poll(device) {
    if (stopped || activePolls.has(device.id)) return;

    const pending = readDevice(device, community)
      .catch(() => ({ status: 'error', errorMessage: 'SNMP request could not be started.' }))
      .then((result) => saveSample(device.id, result))
      .catch((error) => console.error(`Could not save SNMP sample for device ${device.id}:`, error))
      .finally(() => activePolls.delete(device.id));
    activePolls.set(device.id, pending);
  }

  function pollAll() {
    try {
      for (const device of listDevices()) poll(device);
    } catch (error) {
      console.error('Could not load devices for SNMP polling:', error);
    }
  }

  return {
    start() {
      pollAll();
      timer = setInterval(pollAll, intervalMs);
    },
    poll,
    async stop() {
      stopped = true;
      clearInterval(timer);
      await Promise.all(activePolls.values());
    },
  };
}
