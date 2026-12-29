import { parentPort } from 'node:worker_threads';
import bcrypt from 'bcryptjs';

// Runs in its own thread, so the synchronous versions are fine here.
parentPort.on('message', ({ password, hash, cost }) => {
  parentPort.postMessage(
    hash === undefined ? bcrypt.hashSync(password, cost) : bcrypt.compareSync(password, hash),
  );
});
