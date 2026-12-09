import { createSocket } from 'node:dgram';
import { once } from 'node:events';

function readSeverity(message) {
  const match = /^<(0|[1-9][0-9]{0,2})>/.exec(message);
  if (!match) return null;

  const priority = Number(match[1]);
  return priority <= 191 ? priority % 8 : null;
}

export async function openSyslogReceiver({ host, port, saveEvent }) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('SYSLOG_PORT must be an integer from 0 to 65535.');
  }

  const socket = createSocket('udp4');
  socket.on('message', (message, sender) => {
    const rawMessage = message.toString('utf8');
    try {
      saveEvent(sender.address, readSeverity(rawMessage), rawMessage);
    } catch (error) {
      console.error('Could not save Syslog message:', error);
    }
  });

  const listening = once(socket, 'listening');
  socket.bind(port, host);
  try {
    await listening;
  } catch (error) {
    socket.close();
    throw new Error(`Could not bind Syslog receiver to ${host}:${port}: ${error.message}`, { cause: error });
  }

  socket.on('error', (error) => console.error('Syslog receiver error:', error));
  return socket;
}
