let neo4j;
try {
  neo4j = require('neo4j-driver');
} catch {
  neo4j = null;
}
const config = require('./env');

const driver = neo4j
  ? neo4j.driver(
      config.neo4j.uri,
      neo4j.auth.basic(config.neo4j.user, config.neo4j.password),
      {
        maxConnectionLifetime: 3 * 60 * 60 * 1000,
        maxConnectionPoolSize: 50,
        connectionAcquisitionTimeout: 20000
      }
    )
  : {
      session: () => ({ run: async () => ({ records: [] }), close: async () => {} }),
      close: async () => {}
    };

module.exports = {
  driver,
  getSession: (mode) => (driver.session ? driver.session(mode ? { defaultAccessMode: mode } : undefined) : driver.session()),
  close: () => driver.close()
};
