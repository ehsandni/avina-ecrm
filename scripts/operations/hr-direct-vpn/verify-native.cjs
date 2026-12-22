/* Run with node from /workspace inside the existing API container.
 * Uses the deployed native IAM/HR services and real connector authorization.
 * Does not start an application context, listener, timer or browser session.
 */
const path = require('node:path');
const deployed = (name) =>
  require(path.join(process.cwd(), 'apps/api/dist', name));
const { DatabaseService } = deployed('database/database.service.js');
const { IamService } = deployed('iam/iam.service.js');
const { HrService } = deployed('hr/hr.service.js');
const { HrRadanDeviceService } = deployed('hr/hr-radan-device.service.js');

const unused = new Proxy(
  {},
  {
    get() {
      throw new Error('Verification reached an unrelated dependency');
    },
  },
);

function safe(result) {
  if (Array.isArray(result.sources)) return result.sources.map(safe);
  const { branchId, ...summary } = result;
  return summary;
}

(async () => {
  if (
    process.env.HR_RADAN_BASE_URL !== 'http://192.168.8.13:2222' ||
    process.env.HR_RADAN_SECONDARY_BASE_URL !== 'http://192.168.8.15:2222'
  ) {
    throw new Error(
      'Verification requires the approved direct provider endpoints',
    );
  }
  const database = new DatabaseService();
  try {
    const iam = new IamService(database, unused, unused);
    const actor = await iam.authenticateAttendanceConnectorV1(
      process.env.HR_RADAN_ACTOR_ID,
    );
    const hr = new HrService(database, iam, unused, unused);
    const connector = new HrRadanDeviceService(hr, iam);
    for (let pass = 1; pass <= 2; pass++) {
      const result = await connector.sync(actor, true);
      console.log(JSON.stringify({ pass, result: safe(result) }));
      const sources = Array.isArray(result.sources) ? result.sources : [result];
      if (
        sources.length !== 2 ||
        sources.some((source) => source.state !== 'ready')
      ) {
        throw new Error('Both native attendance sources must be ready');
      }
    }
  } finally {
    await database.onModuleDestroy();
  }
})().catch((error) => {
  console.error(JSON.stringify({ error: error.constructor.name }));
  process.exitCode = 1;
});
