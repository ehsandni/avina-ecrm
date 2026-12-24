const ts = require('/workspace/apps/api/node_modules/typescript');
const fs = require('node:fs');
const path = require('node:path');

const config = ts.getParsedCommandLineOfConfigFile(
  '/workspace/apps/api/tsconfig.build.json',
  {},
  {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic(diagnostic) {
      throw new Error(
        ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
      );
    },
  },
);
if (!config) throw new Error('API TypeScript configuration is missing');
const source = '/workspace/apps/api/src/hr/hr-radan-sync-schedule.ts';
const options = {
  ...config.options,
  incremental: false,
  declaration: false,
  declarationMap: false,
  noEmit: false,
  sourceMap: true,
};
delete options.tsBuildInfoFile;
const program = ts.createProgram([source], options);
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length) {
  process.stderr.write(
    ts.formatDiagnosticsWithColorAndContext(diagnostics, {
      getCanonicalFileName: (name) => name,
      getCurrentDirectory: () => process.cwd(),
      getNewLine: () => '\n',
    }),
  );
  process.exit(1);
}
const allowed = new Set([
  'hr-radan-sync-schedule.js',
  'hr-radan-sync-schedule.js.map',
]);
const result = program.emit(program.getSourceFile(source), (name, data) => {
  const output = path.basename(name);
  if (!allowed.has(output)) throw new Error('Unexpected compiler output');
  fs.writeFileSync('/out/' + output, data);
});
if (result.emitSkipped) throw new Error('Schedule module emission failed');
for (const name of allowed) {
  if (!fs.statSync('/out/' + name).size)
    throw new Error('Missing compiler output');
}
console.log('SCOPED_TYPESCRIPT_BUILD_OK');
