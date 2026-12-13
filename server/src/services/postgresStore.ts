import { RequestHandler } from 'express';
import { Pool, PoolClient } from 'pg';
import { requestStore, SystemStore } from './store';

export class PostgresStore {
  private readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString, connectionTimeoutMillis: 5000 });
    this.pool.on('error', error => console.error('PostgreSQL connection error', error.message));
  }

  async initialize() {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(1286277168)');
      await client.query(`
        CREATE TABLE IF NOT EXISTS erp_state (
          id integer PRIMARY KEY CHECK (id = 1),
          snapshot jsonb NOT NULL
        )
      `);
      const exists = await client.query<{ demo: boolean }>(
        "SELECT COALESCE((snapshot->>'demoData')::boolean, false) AS demo FROM erp_state WHERE id = 1"
      );
      if (process.env.NODE_ENV === 'production' && exists.rows[0]?.demo) {
        throw new Error('Production requires a separate database without demo records.');
      }
      if (!exists.rowCount) {
        const seedDemo = process.env.NODE_ENV !== 'production' && process.env.ERP_SEED_DEMO === 'true';
        const store = new SystemStore(seedDemo);
        if (!seedDemo) {
          const name = process.env.ERP_COMPANY_NAME?.trim();
          const email = process.env.ERP_ADMIN_EMAIL?.trim();
          const password = process.env.ERP_ADMIN_PASSWORD;
          if (!name || !email || !password || password.length < 16) {
            throw new Error('Initialize the empty database with ERP_COMPANY_NAME, ERP_ADMIN_EMAIL, and an ERP_ADMIN_PASSWORD of at least 16 characters.');
          }
          store.bootstrap(name, email, password);
        }
        await client.query('INSERT INTO erp_state (id, snapshot) VALUES (1, $1::jsonb)', [store.snapshot()]);
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  close() {
    return this.pool.end();
  }

  middleware: RequestHandler = (req, res, next) => {
    const readOnly = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    let client: PoolClient | undefined;
    void (async () => {
      client = await this.pool.connect();
      const transaction = client;
      if (res.destroyed) {
        transaction.release();
        return;
      }
      await transaction.query(readOnly ? 'BEGIN READ ONLY' : 'BEGIN');
      // All writers share the same lock, including requests that hit a second API process.
      const { rows } = await transaction.query<{ snapshot: Record<string, unknown> }>(
        readOnly ? 'SELECT snapshot FROM erp_state WHERE id = 1'
          : 'SELECT snapshot FROM erp_state WHERE id = 1 FOR UPDATE'
      );
      if (!rows[0]) throw new Error('ERP storage has not been initialized.');

      const currentStore = SystemStore.fromSnapshot(rows[0].snapshot);
      const sendJson = res.json.bind(res);
      let finished = false;
      res.once('close', () => {
        if (finished) return;
        finished = true;
        void transaction.query('ROLLBACK').then(
          () => transaction.release(),
          () => transaction.release(true)
        );
      });
      res.json = body => {
        if (finished) return res;
        finished = true;
        void (async () => {
          let discardConnection = false;
          try {
            if (!readOnly && res.statusCode < 400) {
              await transaction.query('UPDATE erp_state SET snapshot = $1::jsonb WHERE id = 1', [currentStore.snapshot()]);
            }
            await transaction.query(res.statusCode < 400 ? 'COMMIT' : 'ROLLBACK');
            sendJson(body);
          } catch (error) {
            discardConnection = true;
            console.error('ERP transaction failed', error);
            if (!res.destroyed && !res.headersSent) {
              res.status(503);
              sendJson({ success: false, error: { message: 'Could not save the request. Please retry.' } });
            }
          } finally {
            transaction.release(discardConnection);
          }
        })();
        return res;
      };
      requestStore.run(currentStore, next);
    })().catch(error => {
      client?.release(true);
      next(error);
    });
  };
}
