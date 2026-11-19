# Corevelos TypeScript SDK

Use the Corevelos API from Node.js. For a local source build, run `npm ci` and `npm test`.
The released package name is planned as `@corevelos/sdk`.

Set `COREVELOS_API_KEY` in your environment. The default API origin is `https://api.corevelos.com`.
Pass `apiBaseUrl` or set `COREVELOS_API_URL` to target another trusted deployment.

```ts
import { Sandbox } from '@corevelos/sdk'

const sandbox = await Sandbox.create()
try {
  const result = await sandbox.commands.run('echo hello')
  console.log(result.stdout)
} finally {
  await sandbox.kill()
}
```

Sandbox creation consumes account resources. Delete disposable resources when finished.

Apache-2.0. Community support is best effort. See [SECURITY.md](SECURITY.md) to report vulnerabilities privately.
