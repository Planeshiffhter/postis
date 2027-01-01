import {
  Server,
  ServerCredentials,
  credentials,
  ServerUnaryCall,
  sendUnaryData,
  status,
} from '@grpc/grpc-js';
import {
  AuthzedGrpc,
  checkPermission,
  CheckRequest,
  CheckResponse,
} from '@gitroom/nestjs-libraries/prod/batch2/authzed-grpc';

export async function permissionServer(token: string) {
  const server = new Server();
  const state = {
    permission: 2,
    requests: [] as CheckRequest[],
    unavailable: false,
  };
  server.addService(
    { check: checkPermission },
    {
      check(
        call: ServerUnaryCall<CheckRequest, CheckResponse>,
        done: sendUnaryData<CheckResponse>
      ) {
        if (call.metadata.get('authorization')[0] !== 'Bearer ' + token)
          return done({
            code: status.UNAUTHENTICATED,
            message: 'Missing credential',
          });
        if (state.unavailable)
          return done({ code: status.UNAVAILABLE, message: 'Unreachable' });
        state.requests.push(call.request);
        done(null, {
          permissionship: state.permission,
          checkedAt: { token: 'revision-' + state.requests.length },
        });
      },
    }
  );
  const port = await new Promise<number>((resolve, reject) =>
    server.bindAsync(
      '127.0.0.1:0',
      ServerCredentials.createInsecure(),
      (e, p) => (e ? reject(e) : resolve(p))
    )
  );
  const client = new AuthzedGrpc(
    '127.0.0.1:' + port,
    credentials.createInsecure()
  );
  return {
    state,
    client,
    close() {
      client.close();
      server.forceShutdown();
    },
  };
}
