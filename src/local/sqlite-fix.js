// Ocoleste o greseala din node:sqlite (Node 22.15, intalnita si pe alte 22.x): un `db.prepare(...).iterate()` fara
// variabila pentru instructiune poate fi "finalizat" de garbage collector in mijlocul iterarii
// ("statement has been finalized"). Iteratorul tine acum instructiunea in viata pana se termina.
// Se importa o singura data, inainte de orice iterare (vezi src/export/local-build.js); inofensiv pe Node-ul reparat.
import { DatabaseSync } from 'node:sqlite';

const proto = Object.getPrototypeOf(new DatabaseSync(':memory:').prepare('SELECT 1'));
const iterate = proto.iterate;
if (!iterate.__kept) {
  proto.iterate = function keptIterate(...args) {
    const stmt = this;
    const it = iterate.apply(stmt, args);
    return (function* () {
      try { yield* it; } finally { void stmt; }
    })();
  };
  proto.iterate.__kept = true;
}
