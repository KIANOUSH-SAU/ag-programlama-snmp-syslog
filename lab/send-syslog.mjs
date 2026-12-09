import { createSocket } from 'node:dgram';

const socket = createSocket('udp4');
const message = '<14>1 - lab-device demo - - - Step 1 test message';

socket.send(message, 5514, '127.0.0.1', (error) => {
  if (error) {
    console.error(`Syslog gönderimi: ${error.message}`);
    process.exitCode = 1;
  }
  socket.close();
});
