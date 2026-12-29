import { once } from 'node:events';
import net from 'node:net';

/** A connection to `port` that can be cut and restored, to simulate an outage. */
export async function startTcpProxy({ host, port }) {
  const sockets = new Set();
  let isDown = false;
  const server = net.createServer((client) => {
    if (isDown) return client.destroy();
    const target = net.connect({ host, port });
    for (const [socket, peer] of [[client, target], [target, client]]) {
      sockets.add(socket);
      socket.on('error', () => {});
      socket.on('close', () => {
        sockets.delete(socket);
        peer.destroy();
      });
      socket.pipe(peer);
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const dropAll = () => sockets.forEach((socket) => socket.destroy());
  return {
    port: server.address().port,
    cut() {
      isDown = true;
      dropAll();
    },
    restore() {
      isDown = false;
    },
    close() {
      dropAll();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
