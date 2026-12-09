import { createSocket } from 'node:dgram';

const host = '127.0.0.1';
const port = 5514;
const socket = createSocket('udp4');

socket.on('error', (error) => {
  console.error(`Syslog dinleyicisi: ${error.message}`);
  process.exitCode = 1;
  socket.close();
});

socket.on('message', (message, sender) => {
  console.log(`[${sender.address}:${sender.port}] ${message.toString('utf8')}`);
});

socket.bind(port, host, () => {
  console.log(`Syslog dinleyicisi UDP ${host}:${port} adresinde hazır.`);
});
